import { eq, sql } from "drizzle-orm";
import type { db } from "../../db/index.js";
import {
  categories,
  notifications,
  recurringSeries,
  scheduledTransactions,
  userProfiles,
} from "../../db/schema/index.js";

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const INVESTMENT_KEYWORD_RE =
  /\b(sip|sips|mutual\s*funds?|nifty|sensex|index\s*funds?|elss|ppf|nps|epf|rd|fd|etf|sovereign|smallcase|zerodha|groww|coin|kuvera|upstox|angel\s*one|demat|folio|amc|invest(?:ments?|ing)?)\b/i;

function formatLocalIsoDate(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + days));
  return dt.toISOString().slice(0, 10);
}

function addMonthsIso(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const year = y ?? 2026;
  const monthIdx = (m ?? 1) - 1 + months;
  const targetYear = year + Math.floor(monthIdx / 12);
  const targetMonth = ((monthIdx % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d ?? 1, maxDay);
  return new Date(Date.UTC(targetYear, targetMonth, clampedDay)).toISOString().slice(0, 10);
}

function addYearsIso(isoDate: string, years: number): string {
  return addMonthsIso(isoDate, years * 12);
}

/**
 * Advances a scheduled anchor date forward until it reaches or exceeds `targetIso`.
 * Returns null if `endDate` is passed or if advancing exceeds safety bounds.
 */
function resolveScheduledOccurrenceOnOrAfter(
  anchorIso: string,
  frequency: string,
  targetIso: string,
  endDateIso?: string | null,
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorIso)) return null;
  let current = anchorIso;
  let steps = 0;

  while (current < targetIso && steps < 120) {
    steps += 1;
    if (frequency === "weekly") current = addDaysIso(current, 7);
    else if (frequency === "yearly") current = addYearsIso(current, 1);
    else current = addMonthsIso(current, 1);
  }

  if (endDateIso && current > endDateIso) return null;
  return current >= targetIso ? current : null;
}

function resolveRecurringOccurrenceOnOrAfter(
  anchorIso: string,
  intervalDays: number,
  targetIso: string,
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchorIso) || intervalDays <= 0) return null;
  let current = anchorIso;
  let steps = 0;
  while (current < targetIso && steps < 120) {
    steps += 1;
    if (intervalDays >= 27 && intervalDays <= 32) {
      current = addMonthsIso(current, 1);
    } else if (intervalDays >= 355 && intervalDays <= 370) {
      current = addYearsIso(current, 1);
    } else {
      current = addDaysIso(current, intervalDays);
    }
  }
  return current >= targetIso ? current : null;
}

function formatAmount(minor: bigint, currency: string): string {
  const major = Number(minor) / 100;
  const symbol = currency === "INR" ? "₹" : `${currency} `;
  return `${symbol}${major.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function isInvestmentItem(name: string, categoryName?: string | null): boolean {
  if (categoryName && INVESTMENT_KEYWORD_RE.test(categoryName)) return true;
  return INVESTMENT_KEYWORD_RE.test(name);
}

/**
 * Generates idempotent 1-day-ahead unread notifications for scheduled
 * investments / SIPs and recurring bills due tomorrow in the user's timezone.
 */
export async function syncUpcomingReminders(
  tx: DbTransaction,
  userId: string,
  now: Date = new Date(),
): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${userId}:reminders`}, 0))`);

  const [profile] = await tx
    .select({ currency: userProfiles.currency, timezone: userProfiles.timezone })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);

  const currency = profile?.currency ?? "INR";
  const timeZone = profile?.timezone || "Asia/Kolkata";
  const todayIso = formatLocalIsoDate(now, timeZone);
  const tomorrowIso = formatLocalIsoDate(
    new Date(now.getTime() + 24 * 60 * 60 * 1000),
    timeZone,
  );

  const [scheduledRows, recurringRows, categoryRows, existingNotifs] = await Promise.all([
    tx
      .select()
      .from(scheduledTransactions)
      .where(eq(scheduledTransactions.userId, userId)),
    tx
      .select()
      .from(recurringSeries)
      .where(eq(recurringSeries.userId, userId)),
    tx
      .select({ id: categories.id, name: categories.name })
      .from(categories),
    tx
      .select({ type: notifications.type, data: notifications.data })
      .from(notifications)
      .where(eq(notifications.userId, userId)),
  ]);

  const catNameById = new Map(categoryRows.map((c) => [c.id, c.name]));

  const alreadySentKeys = new Set<string>();
  for (const n of existingNotifs) {
    if (
      n.type === "investment_reminder" ||
      n.type === "upcoming_bill_reminder"
    ) {
      const sourceKind = typeof n.data?.sourceKind === "string" ? n.data.sourceKind : "";
      const sourceId = typeof n.data?.sourceId === "string" ? n.data.sourceId : "";
      const dueDate = typeof n.data?.dueDate === "string" ? n.data.dueDate : "";
      if (sourceKind && sourceId && dueDate) {
        alreadySentKeys.add(`${sourceKind}:${sourceId}:${dueDate}`);
      }
    }
  }

  for (const item of scheduledRows) {
    if (!item.active) continue;
    const dueDate = resolveScheduledOccurrenceOnOrAfter(
      item.nextRun,
      item.frequency,
      tomorrowIso,
      item.endDate,
    );
    if (dueDate !== tomorrowIso) continue;

    const dedupeKey = `scheduled:${item.id}:${dueDate}`;
    if (alreadySentKeys.has(dedupeKey)) continue;

    const categoryName = item.categoryId ? catNameById.get(item.categoryId) : null;
    const investment = isInvestmentItem(item.name, categoryName);
    if (!investment && item.direction === "credit") continue;

    const amountLabel = formatAmount(item.amountMinor, currency);
    await tx.insert(notifications).values({
      userId,
      type: investment ? "investment_reminder" : "upcoming_bill_reminder",
      title: investment
        ? `Investment due tomorrow: ${item.name}`
        : `Upcoming payment tomorrow: ${item.name}`,
      body: investment
        ? `Your scheduled ${amountLabel} investment (${item.name}) is due tomorrow (${dueDate}). Keep funds ready.`
        : `${amountLabel} for ${item.name} is scheduled for tomorrow (${dueDate}).`,
      data: {
        sourceKind: "scheduled",
        sourceId: item.id,
        dueDate,
        todayIso,
        amountMinor: item.amountMinor.toString(),
        isInvestment: investment,
      },
    });
    alreadySentKeys.add(dedupeKey);
  }

  for (const series of recurringRows) {
    if (series.status === "dismissed" || series.status === "ended" || series.kind === "salary") {
      continue;
    }
    if (!series.nextExpected) continue;

    const dueDate = resolveRecurringOccurrenceOnOrAfter(
      series.nextExpected,
      series.intervalDays,
      tomorrowIso,
    );
    if (dueDate !== tomorrowIso) continue;

    const dedupeKey = `recurring:${series.id}:${dueDate}`;
    if (alreadySentKeys.has(dedupeKey)) continue;

    const categoryName = series.categoryId ? catNameById.get(series.categoryId) : null;
    const investment = isInvestmentItem(series.merchantName, categoryName);
    const amountLabel = formatAmount(series.avgAmountMinor, currency);

    await tx.insert(notifications).values({
      userId,
      type: investment ? "investment_reminder" : "upcoming_bill_reminder",
      title: investment
        ? `Investment / SIP due tomorrow: ${series.merchantName}`
        : `Upcoming payment tomorrow: ${series.merchantName}`,
      body: investment
        ? `Estimated ${amountLabel} SIP / investment (${series.merchantName}) is expected tomorrow (${dueDate}).`
        : `Estimated ${amountLabel} for ${series.merchantName} (${series.kind}) is expected tomorrow (${dueDate}).`,
      data: {
        sourceKind: "recurring",
        sourceId: series.id,
        dueDate,
        todayIso,
        amountMinor: series.avgAmountMinor.toString(),
        isInvestment: investment,
      },
    });
    alreadySentKeys.add(dedupeKey);
  }
}
