export type RecurringTransaction = {
  id: string;
  merchantName: string | null;
  rawDescription: string;
  categoryId: string | null;
  amountMinor: bigint;
  occurredAt: Date;
  direction: "debit" | "credit";
  currency: string;
};

export type RecurringCandidate = {
  key: string;
  merchantName: string;
  transactionIds: string[];
  categoryId: string | null;
  avgAmountMinor: bigint;
  intervalDays: number;
  nextExpected: string;
  confidence: number;
  kind: "subscription" | "bill" | "salary";
  sampleCount: number;
};

export function normalizeRecurringMerchant(value: string): string {
  return value
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+/g, " ")
    .replace(/\b(?:upi|imps|neft|rtgs|ref|utr|txn|transaction|id)\b/gi, " ")
    .replace(/\b\d{6,}\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

function averageBigInt(values: bigint[]): bigint {
  return values.reduce((sum, value) => sum + value, 0n) / BigInt(values.length);
}

function intervalTolerance(interval: number): number {
  if (interval <= 8) return 2;
  if (interval <= 16) return 3;
  if (interval <= 35) return 5;
  if (interval <= 65) return 8;
  return 11;
}

function classifyKind(direction: "debit" | "credit", intervalDays: number): RecurringCandidate["kind"] {
  if (direction === "credit") return "salary";
  return intervalDays <= 35 ? "subscription" : "bill";
}

/**
 * Detects recurring payment/income patterns using observed transaction history.
 * Requires at least three distinct transaction dates and two reasonably stable gaps.
 */
export function detectRecurringCandidates(
  transactions: RecurringTransaction[],
): RecurringCandidate[] {
  const groups = new Map<string, RecurringTransaction[]>();

  for (const transaction of transactions) {
    if (transaction.amountMinor <= 0n) continue;
    const label = (transaction.merchantName || transaction.rawDescription).trim();
    const normalized = normalizeRecurringMerchant(label);
    if (normalized.length < 3) continue;

    const key = `${transaction.direction}:${transaction.currency}:${normalized}`;
    const group = groups.get(key) ?? [];
    group.push(transaction);
    groups.set(key, group);
  }

  const candidates: RecurringCandidate[] = [];
  for (const [key, group] of groups) {
    const ordered = [...group].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
    // Multiple same-day charges are not independent recurrence observations.
    const distinctDates = ordered.filter((item, index) =>
      index === 0 || item.occurredAt.toISOString().slice(0, 10) !== ordered[index - 1]!.occurredAt.toISOString().slice(0, 10),
    );
    if (distinctDates.length < 3) continue;

    const gaps = distinctDates.slice(1).map((item, index) =>
      Math.round((item.occurredAt.getTime() - distinctDates[index]!.occurredAt.getTime()) / 86_400_000),
    );
    const interval = Math.round(median(gaps));
    if (interval < 5 || interval > 120) continue;

    const tolerance = intervalTolerance(interval);
    const consistentGaps = gaps.filter((gap) => Math.abs(gap - interval) <= tolerance).length;
    const gapConsistency = consistentGaps / gaps.length;
    if (gapConsistency < 0.7) continue;

    const amounts = distinctDates.map((item) => item.amountMinor);
    const averageAmount = averageBigInt(amounts);
    const minAmount = amounts.reduce((min, amount) => amount < min ? amount : min, amounts[0]!);
    const maxAmount = amounts.reduce((max, amount) => amount > max ? amount : max, amounts[0]!);
    const amountStability = maxAmount > 0n
      ? Number((minAmount * 1_000_000n) / maxAmount) / 1_000_000
      : 0;
    const confidence = Math.max(0, Math.min(1, 0.75 * gapConsistency + 0.25 * amountStability));
    if (confidence < 0.65) continue;

    const latest = distinctDates[distinctDates.length - 1]!;
    const next = new Date(latest.occurredAt);
    next.setUTCDate(next.getUTCDate() + interval);
    const categoryIds = new Set(distinctDates.map((item) => item.categoryId).filter((id): id is string => Boolean(id)));

    candidates.push({
      key,
      merchantName: latest.merchantName?.trim() || latest.rawDescription.trim(),
      transactionIds: distinctDates.map((item) => item.id),
      categoryId: categoryIds.size === 1 ? [...categoryIds][0]! : null,
      avgAmountMinor: averageAmount,
      intervalDays: interval,
      nextExpected: next.toISOString().slice(0, 10),
      confidence: Number(confidence.toFixed(4)),
      kind: classifyKind(latest.direction, interval),
      sampleCount: distinctDates.length,
    });
  }

  return candidates.sort((a, b) => b.confidence - a.confidence);
}
