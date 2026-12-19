import type { Request, Response } from "express";
import { and, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { withUserContext } from "../../db/with-user-context.js";
import { calculateEmiMinor, calculateTotalInterestMinor } from "./finance-calculations.js";
import { calculateGoalProjection, getTriggeredGoalMilestones, simulateGoalPlan } from "./goal-calculations.js";
import { calculateProgressiveTax, compareTaxRegimes } from "./tax-calculations.js";
import { categorizeTransaction } from "../categorization/categorization.service.js";
import { detectRecurringCandidates, normalizeRecurringMerchant } from "./recurring-detection.service.js";
import { accounts, assets, assetValuations, categories, goalContributions, goals, loans, merchantRules, notifications, recurringSeries, scheduledTransactions, tags, taxConfigs, taxProfiles, transactionTags, transactions, userProfiles } from "../../db/schema/index.js";

const uuid = z.string().uuid();
const money = z.string().regex(/^\d{1,18}$/).refine((v) => BigInt(v) > 0n, "Amount must be positive.");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const fail = (res: Response, message: string, status = 400): void => { res.status(status).json({ success: false, message }); };
const idParam = (req: Request, res: Response): string | null => { const p = uuid.safeParse(req.params.id); if (!p.success) { fail(res, "Invalid ID."); return null; } return p.data; };

// ------------------------------ Savings goals ------------------------------
const goalInput = z.object({
  name: z.string().trim().min(1).max(120),
  targetMinor: money,
  savedMinor: z.string().regex(/^\d{1,18}$/).optional(),
  deadline: date.optional(),
  linkedAccountId: uuid.optional(),
});

function serializeGoal(goal: typeof goals.$inferSelect, recent3MonthsContributionTotalMinor = 0n) {
  const projection = calculateGoalProjection({
    targetMinor: goal.targetMinor,
    savedMinor: goal.savedMinor,
    deadline: goal.deadline,
    recent3MonthsContributionTotalMinor,
  });
  return {
    ...goal,
    targetMinor: goal.targetMinor.toString(),
    savedMinor: goal.savedMinor.toString(),
    projection: {
      remainingMinor: projection.remainingMinor.toString(),
      progressPercent: projection.progressPercent,
      monthsLeft: projection.monthsLeft,
      requiredMonthlyMinor: projection.requiredMonthlyMinor?.toString() ?? null,
      avgMonthlyContributionMinor: projection.avgMonthlyContributionMinor.toString(),
      projectedMonthsToTarget: projection.projectedMonthsToTarget,
      projectedCompletionDate: projection.projectedCompletionDate,
      paceStatus: projection.paceStatus,
      behindByMonthlyMinor: projection.behindByMonthlyMinor.toString(),
    },
  };
}

export async function listGoals(req: Request, res: Response): Promise<void> {
  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const rows = await tx.select().from(goals).where(eq(goals.userId, req.auth!.id)).orderBy(desc(goals.createdAt));
      if (!rows.length) return [];
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - 90);
      const contribs = await tx
        .select({ goalId: goalContributions.goalId, amountMinor: goalContributions.amountMinor })
        .from(goalContributions)
        .where(and(inArray(goalContributions.goalId, rows.map((r) => r.id)), gte(goalContributions.occurredAt, since)));
      const totals = new Map<string, bigint>();
      for (const c of contribs) {
        totals.set(c.goalId, (totals.get(c.goalId) ?? 0n) + c.amountMinor);
      }
      return rows.map((g) => serializeGoal(g, totals.get(g.id) ?? 0n));
    });
    res.json({ success: true, count: data.length, data });
  } catch (e) { console.error("List goals:", e); fail(res, "Unable to fetch goals.", 500); }
}

export async function getGoalById(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [g] = await tx.select().from(goals).where(and(eq(goals.id, id), eq(goals.userId, req.auth!.id))).limit(1);
      if (!g) return null;
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - 90);
      const contribs = await tx.select().from(goalContributions).where(eq(goalContributions.goalId, id)).orderBy(desc(goalContributions.occurredAt));
      const recentTotal = contribs.filter((c) => c.occurredAt >= since).reduce((sum, c) => sum + c.amountMinor, 0n);
      return {
        ...serializeGoal(g, recentTotal),
        contributions: contribs.map((c) => ({ ...c, amountMinor: c.amountMinor.toString() })),
      };
    });
    if (!data) { fail(res, "Goal not found.", 404); return; }
    res.json({ success: true, data });
  } catch (e) { console.error("Get goal:", e); fail(res, "Unable to fetch goal.", 500); }
}

export async function createGoal(req: Request, res: Response): Promise<void> {
  const p = goalInput.safeParse(req.body); if (!p.success) { fail(res, "Invalid goal details."); return; }
  const todayIso = new Date().toISOString().slice(0, 10);
  if (p.data.deadline && p.data.deadline <= todayIso) {
    fail(res, "Goal deadline must be a future date.");
    return;
  }
  const initialSaved = BigInt(p.data.savedMinor ?? "0");
  if (initialSaved >= BigInt(p.data.targetMinor)) {
    fail(res, "Target amount must be greater than initial saved amount.");
    return;
  }
  try { const data = await withUserContext(req.auth!.id, async (tx) => {
    if (p.data.linkedAccountId) { const [a] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, p.data.linkedAccountId), eq(accounts.userId, req.auth!.id))).limit(1); if (!a) throw new Error("ACCOUNT_NOT_FOUND"); }
    const [g] = await tx.insert(goals).values({ userId: req.auth!.id, name: p.data.name, targetMinor: BigInt(p.data.targetMinor), savedMinor: initialSaved, deadline: p.data.deadline ?? null, linkedAccountId: p.data.linkedAccountId ?? null, status: "active" }).returning(); return g;
  }); if (!data) throw new Error("CREATE_FAILED"); res.status(201).json({ success: true, data: serializeGoal(data, 0n) }); }
  catch (e) { if (e instanceof Error && e.message === "ACCOUNT_NOT_FOUND") { fail(res, "Linked account not found.", 404); return; } console.error("Create goal:", e); fail(res, "Unable to create goal.", 500); }
}

export async function contributeToGoal(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return; const p = z.object({ amountMinor: money, occurredAt: z.coerce.date(), sourceTxnId: uuid.optional() }).safeParse(req.body); if (!p.success) { fail(res, "Invalid contribution details."); return; }
  try { const data = await withUserContext(req.auth!.id, async (tx) => {
    const [g] = await tx.select().from(goals).where(and(eq(goals.id, id), eq(goals.userId, req.auth!.id))).limit(1); if (!g) throw new Error("GOAL_NOT_FOUND");
    if (p.data.sourceTxnId) { const [t] = await tx.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.id, p.data.sourceTxnId), eq(transactions.userId, req.auth!.id))).limit(1); if (!t) throw new Error("TXN_NOT_FOUND"); }
    const amount = BigInt(p.data.amountMinor); const [c] = await tx.insert(goalContributions).values({ goalId: id, amountMinor: amount, occurredAt: p.data.occurredAt, sourceTxnId: p.data.sourceTxnId ?? null }).returning();
    const saved = g.savedMinor + amount;
    const status = saved >= g.targetMinor ? "completed" : "active";
    await tx.update(goals).set({ savedMinor: saved, status }).where(eq(goals.id, id));

    const triggered = getTriggeredGoalMilestones(saved, g.targetMinor);
    if (triggered.length > 0) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${g.id}, 1))`);
      const existingNotifs = await tx.select({ data: notifications.data }).from(notifications).where(and(eq(notifications.userId, req.auth!.id), eq(notifications.type, "goal_milestone")));
      for (const milestone of triggered) {
        const already = existingNotifs.some((n) => n.data?.goalId === g.id && n.data?.milestone === milestone);
        if (!already) {
          await tx.insert(notifications).values({
            userId: req.auth!.id,
            type: "goal_milestone",
            title: milestone === 100 ? `Goal completed: ${g.name}` : `Goal ${milestone}% reached: ${g.name}`,
            body: milestone === 100
              ? `Congratulations! You reached 100% of your target for ${g.name}.`
              : `You have saved ${milestone}% of your target for ${g.name}.`,
            data: { goalId: g.id, milestone },
          });
        }
      }
    }

    return { contribution: c ? { ...c, amountMinor: c.amountMinor.toString() } : null, savedMinor: saved.toString(), targetMinor: g.targetMinor.toString(), status, triggeredMilestones: triggered };
  }); res.status(201).json({ success: true, data }); }
  catch (e) { const m = e instanceof Error ? e.message : ""; if (m === "GOAL_NOT_FOUND" || m === "TXN_NOT_FOUND") { fail(res, "Goal or linked transaction not found.", 404); return; } console.error("Goal contribution:", e); fail(res, "Unable to add contribution.", 500); }
}

export async function withdrawFromGoal(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  const p = z.object({ amountMinor: money }).safeParse(req.body);
  if (!p.success) { fail(res, "Invalid withdrawal amount."); return; }
  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [g] = await tx.select().from(goals).where(and(eq(goals.id, id), eq(goals.userId, req.auth!.id))).limit(1);
      if (!g) throw new Error("GOAL_NOT_FOUND");
      const amount = BigInt(p.data.amountMinor);
      if (amount > g.savedMinor) throw new Error("INSUFFICIENT_GOAL_BALANCE");
      const nextSaved = g.savedMinor - amount;
      const nextStatus = nextSaved >= g.targetMinor ? "completed" : "active";
      const [updated] = await tx.update(goals).set({ savedMinor: nextSaved, status: nextStatus }).where(eq(goals.id, id)).returning();
      return updated;
    });
    if (!data) throw new Error("GOAL_NOT_FOUND");
    res.status(200).json({ success: true, data: serializeGoal(data, 0n) });
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    if (m === "GOAL_NOT_FOUND") { fail(res, "Goal not found.", 404); return; }
    if (m === "INSUFFICIENT_GOAL_BALANCE") { fail(res, "Withdrawal amount exceeds saved goal balance."); return; }
    console.error("Goal withdraw:", e); fail(res, "Unable to withdraw from goal.", 500);
  }
}

export async function simulateGoal(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  const p = z.object({ monthlySavingMinor: money }).safeParse(req.body);
  if (!p.success) { fail(res, "Provide a positive monthlySavingMinor value."); return; }
  try {
    const goal = await withUserContext(req.auth!.id, async (tx) => {
      const [g] = await tx.select().from(goals).where(and(eq(goals.id, id), eq(goals.userId, req.auth!.id))).limit(1);
      return g ?? null;
    });
    if (!goal) { fail(res, "Goal not found.", 404); return; }
    const simulation = simulateGoalPlan({
      targetMinor: goal.targetMinor,
      savedMinor: goal.savedMinor,
      deadline: goal.deadline,
      monthlySavingMinor: BigInt(p.data.monthlySavingMinor),
    });
    res.status(200).json({ success: true, data: simulation });
  } catch (e) { console.error("Goal simulate:", e); fail(res, "Unable to simulate goal.", 500); }
}

export async function getEmergencyFundStatus(req: Request, res: Response): Promise<void> {
  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";

      const liquidAccounts = await tx
        .select({ id: accounts.id, type: accounts.type, openingBalanceMinor: accounts.openingBalanceMinor, currency: accounts.currency, isLiability: accounts.isLiability })
        .from(accounts)
        .where(and(eq(accounts.userId, req.auth!.id), eq(accounts.currency, currency), eq(accounts.isLiability, false), isNull(accounts.archivedAt)));

      const liquidAccountIds = new Set(
        liquidAccounts.filter((a) => a.type === "bank" || a.type === "wallet" || a.type === "cash").map((a) => a.id),
      );
      let liquidBalanceMinor = liquidAccounts
        .filter((a) => liquidAccountIds.has(a.id))
        .reduce((sum, a) => sum + a.openingBalanceMinor, 0n);

      const allTxns = await tx
        .select({ accountId: transactions.accountId, amountMinor: transactions.amountMinor, direction: transactions.direction, isTransfer: transactions.isTransfer, occurredAt: transactions.occurredAt })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), isNull(transactions.deletedAt)));

      const since90 = new Date();
      since90.setUTCDate(since90.getUTCDate() - 90);
      let recentExpenseTotal = 0n;

      for (const txn of allTxns) {
        if (liquidAccountIds.has(txn.accountId)) {
          liquidBalanceMinor += txn.direction === "credit" ? txn.amountMinor : -txn.amountMinor;
        }
        if (txn.direction === "debit" && !txn.isTransfer && txn.occurredAt >= since90) {
          recentExpenseTotal += txn.amountMinor;
        }
      }

      if (liquidBalanceMinor < 0n) liquidBalanceMinor = 0n;
      const avgMonthlyExpenseMinor = recentExpenseTotal / 3n;
      const monthsCovered = avgMonthlyExpenseMinor > 0n
        ? Number((liquidBalanceMinor * 100n) / avgMonthlyExpenseMinor) / 100
        : null;
      const target6MonthsMinor = avgMonthlyExpenseMinor * 6n;

      return {
        currency,
        liquidBalanceMinor: liquidBalanceMinor.toString(),
        avgMonthlyExpenseMinor: avgMonthlyExpenseMinor.toString(),
        monthsCovered,
        recommendedTargetMinor: target6MonthsMinor.toString(),
        shortfallMinor: (target6MonthsMinor > liquidBalanceMinor ? target6MonthsMinor - liquidBalanceMinor : 0n).toString(),
      };
    });
    res.status(200).json({ success: true, data });
  } catch (e) { console.error("Emergency fund status:", e); fail(res, "Unable to calculate emergency fund status.", 500); }
}

// ----------------------------------- Loans ----------------------------------
const loanInput = z.object({ name: z.string().trim().min(1).max(120), principalMinor: money, rateBps: z.number().int().min(0).max(100000), tenureMonths: z.number().int().positive().max(600), emiMinor: money, startDate: date });
export async function listLoans(req: Request, res: Response): Promise<void> { try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(loans).where(eq(loans.userId, req.auth!.id)).orderBy(desc(loans.startDate))); res.json({ success: true, count: data.length, data: data.map((x) => ({ ...x, principalMinor: x.principalMinor.toString(), emiMinor: x.emiMinor.toString() })) }); } catch (e) { console.error(e); fail(res, "Unable to fetch loans.", 500); } }
export async function createLoan(req: Request, res: Response): Promise<void> { const p = loanInput.safeParse(req.body); if (!p.success) { fail(res, "Invalid loan details."); return; } try { const [x] = await withUserContext(req.auth!.id, (tx) => tx.insert(loans).values({ ...p.data, userId: req.auth!.id, principalMinor: BigInt(p.data.principalMinor), emiMinor: BigInt(p.data.emiMinor) }).returning()); if (!x) throw new Error("CREATE_FAILED"); res.status(201).json({ success: true, data: { ...x, principalMinor: x.principalMinor.toString(), emiMinor: x.emiMinor.toString() } }); } catch (e) { console.error(e); fail(res, "Unable to create loan.", 500); } }
export async function deleteLoan(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; try { const [x] = await withUserContext(req.auth!.id, (tx) => tx.delete(loans).where(and(eq(loans.id, id), eq(loans.userId, req.auth!.id))).returning({ id: loans.id })); if (!x) { fail(res, "Loan not found.", 404); return; } res.json({ success: true, message: "Loan deleted." }); } catch (e) { console.error(e); fail(res, "Unable to delete loan.", 500); } }

// ---------------------------- Recurring payments ---------------------------
const KNOWN_SUBSCRIPTION_BRANDS = /\b(spotify|netflix|amazon\s*prime|prime\s*video|hotstar|jiohotstar|youtube\s*premium|apple\s*music|icloud|chatgpt|openai|jiofiber|sonyliv|zee5|cult\.?fit|audible|adobe|canva|notion|google\s*one)\b/i;

type PlanningTx = Parameters<Parameters<typeof withUserContext>[1]>[0];

/**
 * Promotes transactions categorized under "Subscriptions" (or matching well-known OTT/SaaS brands)
 * into recurring_series rows so 1-month statements still populate the Subscriptions screen immediately.
 */
async function syncCategorizedSubscriptions(tx: PlanningTx, userId: string): Promise<Array<{
  id: string;
  merchantName: string;
  intervalDays: number;
  avgAmountMinor: string;
  nextExpected: string;
  confidence: number;
  kind: "subscription";
  sampleCount: number;
  linkedTransactions: number;
  status: "detected";
}>> {
  const userCategories = await tx
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(or(eq(categories.userId, userId), isNull(categories.userId)));

  const subscriptionCategoryIds = new Set(
    userCategories
      .filter((c) => /subscription|ott|streaming/i.test(c.name))
      .map((c) => c.id),
  );

  const debitRows = await tx
    .select({
      id: transactions.id,
      merchantName: transactions.merchantName,
      rawDescription: transactions.rawDescription,
      categoryId: transactions.categoryId,
      amountMinor: transactions.amountMinor,
      occurredAt: transactions.occurredAt,
    })
    .from(transactions)
    .where(and(
      eq(transactions.userId, userId),
      eq(transactions.direction, "debit"),
      eq(transactions.isTransfer, false),
      isNull(transactions.deletedAt),
    ))
    .orderBy(desc(transactions.occurredAt));

  const matchedRows = debitRows.filter((row) => {
    if (row.amountMinor <= 0n) return false;
    if (row.categoryId && subscriptionCategoryIds.has(row.categoryId)) return true;
    const label = `${row.merchantName ?? ""} ${row.rawDescription}`;
    return KNOWN_SUBSCRIPTION_BRANDS.test(label);
  });
  if (matchedRows.length === 0) return [];

  const existingSeries = await tx
    .select()
    .from(recurringSeries)
    .where(eq(recurringSeries.userId, userId));
  const existingKeys = new Set(existingSeries.map((s) => normalizeRecurringMerchant(s.merchantName)));

  const grouped = new Map<string, typeof matchedRows>();
  for (const row of matchedRows) {
    const label = (row.merchantName || row.rawDescription).trim();
    const key = normalizeRecurringMerchant(label) || label.toLowerCase().slice(0, 60);
    if (!key || existingKeys.has(key)) continue;
    const arr = grouped.get(key) ?? [];
    arr.push(row);
    grouped.set(key, arr);
  }

  const createdItems: Array<{
    id: string;
    merchantName: string;
    intervalDays: number;
    avgAmountMinor: string;
    nextExpected: string;
    confidence: number;
    kind: "subscription";
    sampleCount: number;
    linkedTransactions: number;
    status: "detected";
  }> = [];

  for (const [, group] of grouped) {
    const latest = group[0]!;
    const avgMinor = group.reduce((sum, item) => sum + item.amountMinor, 0n) / BigInt(group.length);
    const nextDate = new Date(latest.occurredAt);
    nextDate.setUTCDate(nextDate.getUTCDate() + 30);
    const nextExpected = nextDate.toISOString().slice(0, 10);
    const merchantName = (latest.merchantName || latest.rawDescription).trim().slice(0, 180);

    const [created] = await tx.insert(recurringSeries).values({
      userId,
      merchantName,
      categoryId: latest.categoryId ?? null,
      avgAmountMinor: avgMinor,
      intervalDays: 30,
      nextExpected,
      confidence: 0.88,
      status: "detected",
      kind: "subscription",
    }).returning({ id: recurringSeries.id });
    if (!created) continue;

    const txIds = group.map((g) => g.id);
    const linked = await tx
      .update(transactions)
      .set({ recurringSeriesId: created.id })
      .where(and(
        eq(transactions.userId, userId),
        inArray(transactions.id, txIds),
        isNull(transactions.recurringSeriesId),
      ))
      .returning({ id: transactions.id });

    createdItems.push({
      id: created.id,
      merchantName,
      intervalDays: 30,
      avgAmountMinor: avgMinor.toString(),
      nextExpected,
      confidence: 0.88,
      kind: "subscription",
      sampleCount: group.length,
      linkedTransactions: linked.length,
      status: "detected",
    });
  }

  return createdItems;
}

const recurringInput = z.object({ merchantName: z.string().trim().min(1).max(180), categoryId: uuid.optional(), avgAmountMinor: money, intervalDays: z.number().int().min(1).max(365), nextExpected: date.optional(), confidence: z.number().min(0).max(1).optional(), kind: z.enum(["subscription", "bill", "emi", "salary"]), status: z.enum(["detected", "confirmed", "dismissed", "ended"]).default("detected") });
export async function listRecurring(req: Request, res: Response): Promise<void> { try { const data = await withUserContext(req.auth!.id, async (tx) => { await syncCategorizedSubscriptions(tx, req.auth!.id); return tx.select().from(recurringSeries).where(eq(recurringSeries.userId, req.auth!.id)).orderBy(desc(recurringSeries.nextExpected)); }); res.json({ success: true, count: data.length, data: data.map((x) => ({ ...x, avgAmountMinor: x.avgAmountMinor.toString() })) }); } catch (e) { console.error(e); fail(res, "Unable to fetch recurring payments.", 500); } }
export async function createRecurring(req: Request, res: Response): Promise<void> { const p = recurringInput.safeParse(req.body); if (!p.success) { fail(res, "Invalid recurring payment details."); return; } try { const [x] = await withUserContext(req.auth!.id, async (tx) => { if (p.data.categoryId) { const [c] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, p.data.categoryId), or(eq(categories.userId, req.auth!.id), isNull(categories.userId)))).limit(1); if (!c) throw new Error("CATEGORY_NOT_FOUND"); } return tx.insert(recurringSeries).values({ userId: req.auth!.id, merchantName: p.data.merchantName, avgAmountMinor: BigInt(p.data.avgAmountMinor), intervalDays: p.data.intervalDays, categoryId: p.data.categoryId ?? null, nextExpected: p.data.nextExpected ?? null, confidence: p.data.confidence ?? null, kind: p.data.kind, status: p.data.status }).returning(); }); if (!x) throw new Error("CREATE_FAILED"); res.status(201).json({ success: true, data: { ...x, avgAmountMinor: x.avgAmountMinor.toString() } }); } catch (e) { if (e instanceof Error && e.message === "CATEGORY_NOT_FOUND") { fail(res, "Category not found.", 404); return; } console.error(e); fail(res, "Unable to create recurring payment.", 500); } }
export async function updateRecurringStatus(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; const p = z.object({ status: z.enum(["detected", "confirmed", "dismissed", "ended"]) }).safeParse(req.body); if (!p.success) { fail(res, "Invalid recurring status."); return; } try { const [x] = await withUserContext(req.auth!.id, (tx) => tx.update(recurringSeries).set({ status: p.data.status }).where(and(eq(recurringSeries.id, id), eq(recurringSeries.userId, req.auth!.id))).returning()); if (!x) { fail(res, "Recurring payment not found.", 404); return; } res.json({ success: true, data: { ...x, avgAmountMinor: x.avgAmountMinor.toString() } }); } catch (e) { console.error(e); fail(res, "Unable to update recurring payment.", 500); } }

// ----------------------------------- Tags -----------------------------------
export async function listTags(req: Request, res: Response): Promise<void> { try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(tags).where(eq(tags.userId, req.auth!.id)).orderBy(tags.name)); res.json({ success: true, count: data.length, data }); } catch (e) { console.error(e); fail(res, "Unable to fetch tags.", 500); } }
export async function createTag(req: Request, res: Response): Promise<void> { const p = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(req.body); if (!p.success) { fail(res, "Tag name is required (max 40 characters)."); return; } try { const [x] = await withUserContext(req.auth!.id, (tx) => tx.insert(tags).values({ userId: req.auth!.id, name: p.data.name }).returning()); res.status(201).json({ success: true, data: x }); } catch (e) { console.error(e); fail(res, "Unable to create tag. Tag names must be unique.", 409); } }
export async function deleteTag(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; try { const [x] = await withUserContext(req.auth!.id, (tx) => tx.delete(tags).where(and(eq(tags.id, id), eq(tags.userId, req.auth!.id))).returning({ id: tags.id })); if (!x) { fail(res, "Tag not found.", 404); return; } res.json({ success: true, message: "Tag deleted." }); } catch (e) { console.error(e); fail(res, "Unable to delete tag.", 500); } }
export async function replaceTransactionTags(req: Request, res: Response): Promise<void> { const p = z.object({ tagIds: z.array(uuid).max(30) }).safeParse(req.body); if (!p.success) { fail(res, "Invalid tag IDs."); return; } const txnId = uuid.safeParse(req.params.id); if (!txnId.success) { fail(res, "Invalid transaction ID."); return; } try { await withUserContext(req.auth!.id, async (tx) => { const [t] = await tx.select({ id: transactions.id }).from(transactions).where(and(eq(transactions.id, txnId.data), eq(transactions.userId, req.auth!.id))).limit(1); if (!t) throw new Error("TXN_NOT_FOUND"); const ids = [...new Set(p.data.tagIds)]; if (ids.length) { const owned = await tx.select({ id: tags.id }).from(tags).where(and(eq(tags.userId, req.auth!.id), inArray(tags.id, ids))); if (owned.length !== ids.length) throw new Error("TAG_NOT_OWNED"); } await tx.delete(transactionTags).where(eq(transactionTags.transactionId, txnId.data)); if (ids.length) await tx.insert(transactionTags).values(ids.map((tagId) => ({ transactionId: txnId.data, tagId }))); }); res.json({ success: true, message: "Transaction tags updated." }); } catch (e) { const m = e instanceof Error ? e.message : ""; if (m === "TXN_NOT_FOUND") { fail(res, "Transaction not found.", 404); return; } if (m === "TAG_NOT_OWNED") { fail(res, "One or more tags are invalid."); return; } console.error(e); fail(res, "Unable to update transaction tags.", 500); } }

// -------------------------------- Tax profiles ------------------------------
export async function calculateTaxEstimate(req: Request, res: Response): Promise<void> {
  const schema = z.object({
    grossIncomeMinor: z.string().regex(/^\d{1,18}$/),
    deductionsMinor: z.string().regex(/^\d{1,18}$/).optional(),
    standardDeductionMinor: z.string().regex(/^\d{1,18}$/).optional(),
    slabs: z.array(z.object({ upToMinor: z.string().regex(/^\d{1,18}$/).nullable(), rateBps: z.number().int().min(0).max(10000) })).min(1).max(20),
    rebate: z.object({ taxableIncomeLimitMinor: z.string().regex(/^\d{1,18}$/), maximumMinor: z.string().regex(/^\d{1,18}$/) }).optional(),
    cessBps: z.number().int().min(0).max(5000).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { fail(res, "Invalid tax estimate inputs. Supply ordered tax slabs in minor currency units."); return; }
  try { res.json({ success: true, data: calculateProgressiveTax(parsed.data) }); }
  catch (error) { fail(res, error instanceof Error ? error.message : "Unable to calculate tax estimate."); }
}

export async function getTaxConfigs(req: Request, res: Response): Promise<void> {
  const fyParam = typeof req.query.fy === "string" ? z.string().regex(/^20\d{2}-\d{2}$/).safeParse(req.query.fy) : null;
  if (fyParam && !fyParam.success) { fail(res, "Invalid FY format. Expected YYYY-YY."); return; }
  try {
    const data = await withUserContext(req.auth!.id, (tx) =>
      fyParam?.success
        ? tx.select().from(taxConfigs).where(eq(taxConfigs.fy, fyParam.data))
        : tx.select().from(taxConfigs),
    );
    res.json({ success: true, count: data.length, data });
  } catch (e) { console.error("Get tax configs:", e); fail(res, "Unable to fetch tax configurations.", 500); }
}

export async function compareUserTaxRegimes(req: Request, res: Response): Promise<void> {
  const optMoney = z.string().regex(/^\d{1,18}$/).optional();
  const schema = z.object({
    fy: z.string().regex(/^20\d{2}-\d{2}$/).default("2025-26"),
    grossSalaryMinor: z.string().regex(/^\d{1,18}$/),
    basicSalaryMinor: optMoney,
    actualHraMinor: optMoney,
    rentPaidMinor: optMoney,
    isMetro: z.boolean().default(true),
    sec80CMinor: optMoney,
    sec80DMinor: optMoney,
    sec80CCD1BMinor: optMoney,
    homeLoanInterestMinor: optMoney,
    otherDeductionsMinor: optMoney,
    saveProfile: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) { fail(res, "Invalid tax comparison inputs."); return; }

  try {
    const { fy, saveProfile, ...inputs } = parsed.data;
    const output = await withUserContext(req.auth!.id, async (tx) => {
      const configs = await tx.select().from(taxConfigs).where(eq(taxConfigs.fy, fy));
      const oldCfg = configs.find((c) => c.regime === "old")?.config;
      const newCfg = configs.find((c) => c.regime === "new")?.config;
      if (!oldCfg || !newCfg) return null;

      const comparison = compareTaxRegimes(inputs, oldCfg, newCfg);
      if (saveProfile) {
        const [existing] = await tx.select({ id: taxProfiles.id }).from(taxProfiles).where(and(eq(taxProfiles.userId, req.auth!.id), eq(taxProfiles.fy, fy))).limit(1);
        const deductionsRecord = {
          basicSalaryMinor: inputs.basicSalaryMinor ?? "0",
          actualHraMinor: inputs.actualHraMinor ?? "0",
          rentPaidMinor: inputs.rentPaidMinor ?? "0",
          isMetro: inputs.isMetro,
          sec80CMinor: inputs.sec80CMinor ?? "0",
          sec80DMinor: inputs.sec80DMinor ?? "0",
          sec80CCD1BMinor: inputs.sec80CCD1BMinor ?? "0",
          homeLoanInterestMinor: inputs.homeLoanInterestMinor ?? "0",
        };
        if (existing) {
          await tx.update(taxProfiles).set({ grossMinor: BigInt(inputs.grossSalaryMinor), deductions: deductionsRecord, result: comparison }).where(eq(taxProfiles.id, existing.id));
        } else {
          await tx.insert(taxProfiles).values({ userId: req.auth!.id, fy, grossMinor: BigInt(inputs.grossSalaryMinor), deductions: deductionsRecord, result: comparison });
        }
      }
      return {
        fy,
        sources: configs.map((c) => ({ regime: c.regime, sourceUrl: c.sourceUrl, effectiveFrom: c.effectiveFrom, verifiedAt: c.verifiedAt })),
        ...comparison,
      };
    });

    if (!output) { fail(res, `Tax configuration for FY ${parsed.data.fy} was not found.`, 404); return; }
    res.status(200).json({ success: true, data: output });
  } catch (e) { console.error("Compare tax regimes:", e); fail(res, "Unable to compare tax regimes.", 500); }
}

export async function getAutoEligibleTaxTransactions(req: Request, res: Response): Promise<void> {
  const fy = typeof req.query.fy === "string" && /^20\d{2}-\d{2}$/.test(req.query.fy) ? req.query.fy : "2025-26";
  const startYear = Number(fy.slice(0, 4));
  const fyStart = new Date(Date.UTC(startYear, 3, 1)); // April 1
  const fyEnd = new Date(Date.UTC(startYear + 1, 3, 1)); // April 1 next year

  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const txns = await tx
        .select({ id: transactions.id, occurredAt: transactions.occurredAt, amountMinor: transactions.amountMinor, merchantName: transactions.merchantName, rawDescription: transactions.rawDescription, currency: transactions.currency })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.direction, "debit"), eq(transactions.isTransfer, false), gte(transactions.occurredAt, fyStart), isNull(transactions.deletedAt)));

      const inFy = txns.filter((t) => t.occurredAt < fyEnd);
      const sec80CRegex = /\b(?:elss|ppf|epf|lic|life insurance|sukanya|tuition|nsc|tax saver)\b/i;
      const sec80DRegex = /\b(?:health insurance|mediclaim|star health|hdfc ergo|niva bupa|care health)\b/i;
      const sec80CCDRegex = /\b(?:nps|national pension)\b/i;

      let sec80CTotal = 0n;
      let sec80DTotal = 0n;
      let sec80CCDTotal = 0n;
      const matched: Array<{ id: string; section: string; amountMinor: string; merchant: string; occurredAt: string }> = [];

      for (const t of inFy) {
        const text = `${t.merchantName ?? ""} ${t.rawDescription}`;
        let section: string | null = null;
        if (sec80CCDRegex.test(text)) { section = "80CCD(1B)"; sec80CCDTotal += t.amountMinor; }
        else if (sec80DRegex.test(text)) { section = "80D"; sec80DTotal += t.amountMinor; }
        else if (sec80CRegex.test(text)) { section = "80C"; sec80CTotal += t.amountMinor; }
        if (section) {
          matched.push({ id: t.id, section, amountMinor: t.amountMinor.toString(), merchant: t.merchantName ?? t.rawDescription, occurredAt: t.occurredAt.toISOString() });
        }
      }

      return {
        fy,
        totals: {
          sec80CMinor: sec80CTotal.toString(),
          sec80DMinor: sec80DTotal.toString(),
          sec80CCD1BMinor: sec80CCDTotal.toString(),
        },
        matchedCount: matched.length,
        matched,
      };
    });
    res.json({ success: true, data });
  } catch (e) { console.error("Auto-eligible tax txns:", e); fail(res, "Unable to scan tax-eligible transactions.", 500); }
}

export async function getTaxProfiles(req: Request, res: Response): Promise<void> { try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(taxProfiles).where(eq(taxProfiles.userId, req.auth!.id))); res.json({ success: true, count: data.length, data: data.map((x) => ({ ...x, grossMinor: x.grossMinor?.toString() ?? null })) }); } catch (e) { console.error(e); fail(res, "Unable to fetch tax profiles.", 500); } }
export async function saveTaxProfile(req: Request, res: Response): Promise<void> { const p = z.object({ fy: z.string().regex(/^20\d{2}-\d{2}$/), grossMinor: z.string().regex(/^\d{1,18}$/).optional(), deductions: z.record(z.string(), z.unknown()).optional(), result: z.record(z.string(), z.unknown()).optional() }).safeParse(req.body); if (!p.success) { fail(res, "Invalid tax profile."); return; } try { const data = await withUserContext(req.auth!.id, async (tx) => { const [existing] = await tx.select({ id: taxProfiles.id }).from(taxProfiles).where(and(eq(taxProfiles.userId, req.auth!.id), eq(taxProfiles.fy, p.data.fy))).limit(1); if (existing) { const [x] = await tx.update(taxProfiles).set({ grossMinor: p.data.grossMinor ? BigInt(p.data.grossMinor) : null, deductions: p.data.deductions ?? null, result: p.data.result ?? null }).where(eq(taxProfiles.id, existing.id)).returning(); return x; } const [x] = await tx.insert(taxProfiles).values({ userId: req.auth!.id, fy: p.data.fy, grossMinor: p.data.grossMinor ? BigInt(p.data.grossMinor) : null, deductions: p.data.deductions ?? null, result: p.data.result ?? null }).returning(); return x; }); res.status(200).json({ success: true, data: data ? { ...data, grossMinor: data.grossMinor?.toString() ?? null } : null }); } catch (e) { console.error(e); fail(res, "Unable to save tax profile.", 500); } }

// -------------------------- Merchant categorization ------------------------
const ruleInput = z.object({ pattern: z.string().trim().min(1).max(200), matchType: z.enum(["exact", "contains", "regex"]), categoryId: uuid, merchantName: z.string().trim().max(180).optional(), priority: z.number().int().min(0).max(10000).default(0) });
export async function listMerchantRules(req: Request, res: Response): Promise<void> { try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(merchantRules).where(eq(merchantRules.userId, req.auth!.id)).orderBy(desc(merchantRules.priority))); res.json({ success: true, count: data.length, data }); } catch (e) { console.error(e); fail(res, "Unable to fetch merchant rules.", 500); } }
export async function createMerchantRule(req: Request, res: Response): Promise<void> { const p = ruleInput.safeParse(req.body); if (!p.success) { fail(res, "Invalid merchant rule."); return; } try { const [x] = await withUserContext(req.auth!.id, async (tx) => { const [c] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, p.data.categoryId), or(eq(categories.userId, req.auth!.id), isNull(categories.userId)))).limit(1); if (!c) throw new Error("CATEGORY_NOT_FOUND"); if (p.data.matchType === "regex") { try { new RegExp(p.data.pattern); } catch { throw new Error("INVALID_REGEX"); } } return tx.insert(merchantRules).values({ ...p.data, userId: req.auth!.id, merchantName: p.data.merchantName ?? null }).returning(); }); res.status(201).json({ success: true, data: x }); } catch (e) { const m = e instanceof Error ? e.message : ""; if (m === "CATEGORY_NOT_FOUND") { fail(res, "Category not found.", 404); return; } if (m === "INVALID_REGEX") { fail(res, "Invalid regular expression."); return; } console.error(e); fail(res, "Unable to create merchant rule.", 500); } }
export async function deleteMerchantRule(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; try { const [x] = await withUserContext(req.auth!.id, (tx) => tx.delete(merchantRules).where(and(eq(merchantRules.id, id), eq(merchantRules.userId, req.auth!.id))).returning({ id: merchantRules.id })); if (!x) { fail(res, "Merchant rule not found.", 404); return; } res.json({ success: true, message: "Merchant rule deleted." }); } catch (e) { console.error(e); fail(res, "Unable to delete merchant rule.", 500); } }

/** Detects recurring debits and salary credits from observed transaction history. */
export async function detectRecurringPayments(req: Request, res: Response): Promise<void> {
  try {
    const result = await withUserContext(req.auth!.id, async (tx) => {
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - 210);
      const [profile] = await tx
        .select({ currency: userProfiles.currency })
        .from(userProfiles)
        .where(eq(userProfiles.userId, req.auth!.id))
        .limit(1);
      const currency = profile?.currency ?? "INR";

      const rows = await tx
        .select({
          id: transactions.id,
          merchantName: transactions.merchantName,
          rawDescription: transactions.rawDescription,
          categoryId: transactions.categoryId,
          amountMinor: transactions.amountMinor,
          occurredAt: transactions.occurredAt,
          direction: transactions.direction,
          currency: transactions.currency,
        })
        .from(transactions)
        .where(and(
          eq(transactions.userId, req.auth!.id),
          inArray(transactions.direction, ["debit", "credit"]),
          eq(transactions.currency, currency),
          eq(transactions.isTransfer, false),
          gte(transactions.occurredAt, since),
          isNull(transactions.deletedAt),
        ))
        .orderBy(transactions.occurredAt);

      const candidates = detectRecurringCandidates(rows);
      const existingSeries = await tx
        .select()
        .from(recurringSeries)
        .where(eq(recurringSeries.userId, req.auth!.id));

      const detectedItems: Array<{
        id: string;
        merchantName: string;
        intervalDays: number;
        avgAmountMinor: string;
        nextExpected: string;
        confidence: number;
        kind: "subscription" | "bill" | "salary";
        sampleCount: number;
        linkedTransactions: number;
        status: "detected" | "confirmed";
      }> = [];
      let updatedCount = 0;
      let skippedExistingCount = 0;

      for (const candidate of candidates) {
        const normalizedName = normalizeRecurringMerchant(candidate.merchantName);
        const existing = existingSeries.find((item) =>
          normalizeRecurringMerchant(item.merchantName) === normalizedName
          && (item.kind === "salary") === (candidate.kind === "salary"),
        );

        if (existing && (existing.status === "dismissed" || existing.status === "ended")) {
          skippedExistingCount += 1;
          continue;
        }

        let seriesId: string;
        let status: "detected" | "confirmed";
        if (existing) {
          seriesId = existing.id;
          status = existing.status === "confirmed" ? "confirmed" : "detected";
          await tx.update(recurringSeries).set({
            merchantName: candidate.merchantName,
            categoryId: candidate.categoryId,
            avgAmountMinor: candidate.avgAmountMinor,
            intervalDays: candidate.intervalDays,
            nextExpected: candidate.nextExpected,
            confidence: candidate.confidence,
            kind: candidate.kind,
          }).where(and(
            eq(recurringSeries.id, existing.id),
            eq(recurringSeries.userId, req.auth!.id),
          ));
          updatedCount += 1;
        } else {
          const [created] = await tx.insert(recurringSeries).values({
            userId: req.auth!.id,
            merchantName: candidate.merchantName,
            categoryId: candidate.categoryId,
            avgAmountMinor: candidate.avgAmountMinor,
            intervalDays: candidate.intervalDays,
            nextExpected: candidate.nextExpected,
            confidence: candidate.confidence,
            status: "detected",
            kind: candidate.kind,
          }).returning({ id: recurringSeries.id });
          if (!created) continue;
          seriesId = created.id;
          status = "detected";
        }

        const linked = await tx.update(transactions).set({ recurringSeriesId: seriesId }).where(and(
          eq(transactions.userId, req.auth!.id),
          inArray(transactions.id, candidate.transactionIds),
          or(isNull(transactions.recurringSeriesId), eq(transactions.recurringSeriesId, seriesId)),
        )).returning({ id: transactions.id });

        detectedItems.push({
          id: seriesId,
          merchantName: candidate.merchantName,
          intervalDays: candidate.intervalDays,
          avgAmountMinor: candidate.avgAmountMinor.toString(),
          nextExpected: candidate.nextExpected,
          confidence: candidate.confidence,
          kind: candidate.kind,
          sampleCount: candidate.sampleCount,
          linkedTransactions: linked.length,
          status,
        });
      }

      const promotedSubscriptions = await syncCategorizedSubscriptions(tx, req.auth!.id);
      for (const item of promotedSubscriptions) {
        detectedItems.push(item);
      }

      return {
        detectedCount: detectedItems.length,
        createdCount: detectedItems.filter((item) => !existingSeries.some((series) => series.id === item.id)).length,
        updatedCount,
        skippedExistingCount,
        items: detectedItems,
      };
    });

    res.status(200).json({
      success: true,
      message: "Recurring payment detection completed.",
      data: result,
    });
  } catch (error) {
    console.error("Recurring detection:", error);
    fail(res, "Unable to detect recurring payments.", 500);
  }
}

export async function updateGoal(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  const p = z.object({ name: z.string().trim().min(1).max(120).optional(), targetMinor: money.optional(), deadline: date.nullable().optional(), linkedAccountId: uuid.nullable().optional(), status: z.enum(["active", "completed", "paused", "cancelled"]).optional() }).refine((x) => Object.keys(x).length > 0).safeParse(req.body);
  if (!p.success) { fail(res, "Invalid goal update."); return; }
  try { const [goal] = await withUserContext(req.auth!.id, async (tx) => {
    if (p.data.linkedAccountId) { const [account] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, p.data.linkedAccountId), eq(accounts.userId, req.auth!.id))).limit(1); if (!account) throw new Error("ACCOUNT_NOT_FOUND"); }
    const { targetMinor, ...rest } = p.data;
    return tx.update(goals).set({ ...rest, ...(targetMinor !== undefined ? { targetMinor: BigInt(targetMinor) } : {}) }).where(and(eq(goals.id, id), eq(goals.userId, req.auth!.id))).returning();
  }); if (!goal) { fail(res, "Goal not found.", 404); return; } res.json({ success: true, data: { ...goal, targetMinor: goal.targetMinor.toString(), savedMinor: goal.savedMinor.toString() } }); }
  catch (e) { if (e instanceof Error && e.message === "ACCOUNT_NOT_FOUND") { fail(res, "Linked account not found.", 404); return; } console.error(e); fail(res, "Unable to update goal.", 500); }
}
export async function deleteGoal(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; try { const [goal] = await withUserContext(req.auth!.id, (tx) => tx.delete(goals).where(and(eq(goals.id, id), eq(goals.userId, req.auth!.id))).returning({ id: goals.id })); if (!goal) { fail(res, "Goal not found.", 404); return; } res.json({ success: true, message: "Goal deleted." }); } catch (e) { console.error(e); fail(res, "Unable to delete goal.", 500); } }
export async function listGoalContributions(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; try { const data = await withUserContext(req.auth!.id, async (tx) => { const [goal] = await tx.select({ id: goals.id }).from(goals).where(and(eq(goals.id, id), eq(goals.userId, req.auth!.id))).limit(1); if (!goal) return null; const rows = await tx.select().from(goalContributions).where(eq(goalContributions.goalId, id)).orderBy(desc(goalContributions.occurredAt)); return rows.map((x) => ({ ...x, amountMinor: x.amountMinor.toString() })); }); if (!data) { fail(res, "Goal not found.", 404); return; } res.json({ success: true, count: data.length, data }); } catch (e) { console.error(e); fail(res, "Unable to fetch contributions.", 500); } }

export async function updateLoan(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; const p = loanInput.partial().refine((x) => Object.keys(x).length > 0).safeParse(req.body); if (!p.success) { fail(res, "Invalid loan update."); return; } try { const [loan] = await withUserContext(req.auth!.id, (tx) => tx.update(loans).set({ ...(p.data.name !== undefined ? { name: p.data.name } : {}), ...(p.data.principalMinor !== undefined ? { principalMinor: BigInt(p.data.principalMinor) } : {}), ...(p.data.rateBps !== undefined ? { rateBps: p.data.rateBps } : {}), ...(p.data.tenureMonths !== undefined ? { tenureMonths: p.data.tenureMonths } : {}), ...(p.data.emiMinor !== undefined ? { emiMinor: BigInt(p.data.emiMinor) } : {}), ...(p.data.startDate !== undefined ? { startDate: p.data.startDate } : {}) }).where(and(eq(loans.id, id), eq(loans.userId, req.auth!.id))).returning()); if (!loan) { fail(res, "Loan not found.", 404); return; } res.json({ success: true, data: { ...loan, principalMinor: loan.principalMinor.toString(), emiMinor: loan.emiMinor.toString() } }); } catch (e) { console.error(e); fail(res, "Unable to update loan.", 500); } }
export async function deleteRecurring(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; try { const [item] = await withUserContext(req.auth!.id, (tx) => tx.delete(recurringSeries).where(and(eq(recurringSeries.id, id), eq(recurringSeries.userId, req.auth!.id))).returning({ id: recurringSeries.id })); if (!item) { fail(res, "Recurring payment not found.", 404); return; } res.json({ success: true, message: "Recurring payment deleted." }); } catch (e) { console.error(e); fail(res, "Unable to delete recurring payment.", 500); } }
export async function updateMerchantRule(req: Request, res: Response): Promise<void> { const id = idParam(req, res); if (!id) return; const p = ruleInput.partial().refine((x) => Object.keys(x).length > 0).safeParse(req.body); if (!p.success) { fail(res, "Invalid merchant rule update."); return; } try { const [rule] = await withUserContext(req.auth!.id, async (tx) => { if (p.data.categoryId) { const [category] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, p.data.categoryId), or(eq(categories.userId, req.auth!.id), isNull(categories.userId)))).limit(1); if (!category) throw new Error("CATEGORY_NOT_FOUND"); } if (p.data.matchType === "regex" && p.data.pattern) { try { new RegExp(p.data.pattern); } catch { throw new Error("INVALID_REGEX"); } } return tx.update(merchantRules).set(p.data).where(and(eq(merchantRules.id, id), eq(merchantRules.userId, req.auth!.id))).returning(); }); if (!rule) { fail(res, "Merchant rule not found.", 404); return; } res.json({ success: true, data: rule }); } catch (e) { const m = e instanceof Error ? e.message : ""; if (m === "CATEGORY_NOT_FOUND") { fail(res, "Category not found.", 404); return; } if (m === "INVALID_REGEX") { fail(res, "Invalid regular expression."); return; } console.error(e); fail(res, "Unable to update merchant rule.", 500); } }

export async function calculateLoanEmi(req: Request, res: Response): Promise<void> {
  const p = z.object({ principalMinor: money, rateBps: z.number().int().min(0).max(100000), tenureMonths: z.number().int().positive().max(600) }).safeParse(req.body);
  if (!p.success) { fail(res, "Invalid loan calculation inputs."); return; }
  try {
    const principal = BigInt(p.data.principalMinor);
    const emi = calculateEmiMinor(principal, p.data.rateBps, p.data.tenureMonths);
    const totalInterest = calculateTotalInterestMinor(emi, p.data.tenureMonths, principal);
    res.json({ success: true, data: { emiMinor: emi.toString(), totalPaymentMinor: (emi * BigInt(p.data.tenureMonths)).toString(), totalInterestMinor: totalInterest.toString(), principalMinor: principal.toString(), rateBps: p.data.rateBps, tenureMonths: p.data.tenureMonths } });
  } catch (error) { fail(res, error instanceof Error ? error.message : "Unable to calculate EMI."); }
}

export async function applyMerchantRules(req: Request, res: Response): Promise<void> {
  try {
    const result = await withUserContext(req.auth!.id, async (tx) => {
      const rules = await tx.select().from(merchantRules).where(eq(merchantRules.userId, req.auth!.id)).orderBy(desc(merchantRules.priority));
      const uncategorized = await tx.select({ id: transactions.id, merchantName: transactions.merchantName, rawDescription: transactions.rawDescription }).from(transactions).where(and(eq(transactions.userId, req.auth!.id), isNull(transactions.categoryId), isNull(transactions.deletedAt))).limit(5000);
      let categorized = 0;
      for (const transaction of uncategorized) {
        const matched = categorizeTransaction({
          merchantName: transaction.merchantName,
          description: transaction.rawDescription,
          rules,
        });
        if (!matched) continue;
        const [updated] = await tx.update(transactions).set({
          categoryId: matched.categoryId,
          categorySource: matched.source,
          categoryConfidence: matched.confidence,
          needsReview: false,
        }).where(and(eq(transactions.id, transaction.id), eq(transactions.userId, req.auth!.id), isNull(transactions.categoryId))).returning({ id: transactions.id });
        if (updated) categorized += 1;
      }
      return { scanned: uncategorized.length, categorized, unmatched: uncategorized.length - categorized, skippedRegexChecks: 0 };
    });
    res.json({ success: true, message: "Merchant rules applied.", data: result });
  } catch (error) { console.error("Apply merchant rules:", error); fail(res, "Unable to apply merchant rules.", 500); }
}

// ------------------------- M13: Assets & Valuations -------------------------
const assetTypes = ["fd", "mutual_fund", "stock", "gold", "property", "epf", "ppf", "other"] as const;
const assetInput = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(assetTypes),
  institution: z.string().trim().max(120).optional(),
  currentValueMinor: z.string().regex(/^\d{1,18}$/),
  currency: z.string().regex(/^[A-Z]{3}$/).default("INR"),
  asOf: date.optional(),
  notes: z.string().trim().max(500).optional(),
});

export async function listAssets(req: Request, res: Response): Promise<void> {
  try {
    const rows = await withUserContext(req.auth!.id, (tx) =>
      tx.select().from(assets).where(and(eq(assets.userId, req.auth!.id), isNull(assets.archivedAt))).orderBy(desc(assets.currentValueMinor)),
    );
    res.json({ success: true, count: rows.length, data: rows.map((a) => ({ ...a, currentValueMinor: a.currentValueMinor.toString() })) });
  } catch (e) { console.error("List assets:", e); fail(res, "Unable to fetch assets.", 500); }
}

export async function createAsset(req: Request, res: Response): Promise<void> {
  const p = assetInput.safeParse(req.body);
  if (!p.success) { fail(res, "Invalid asset details."); return; }
  const asOf = p.data.asOf ?? new Date().toISOString().slice(0, 10);
  try {
    const created = await withUserContext(req.auth!.id, async (tx) => {
      const [asset] = await tx.insert(assets).values({
        userId: req.auth!.id,
        name: p.data.name,
        type: p.data.type,
        institution: p.data.institution ?? null,
        currentValueMinor: BigInt(p.data.currentValueMinor),
        currency: p.data.currency,
        asOf,
        notes: p.data.notes ?? null,
      }).returning();
      if (asset) {
        await tx.insert(assetValuations).values({ assetId: asset.id, valueMinor: asset.currentValueMinor, asOf });
      }
      return asset;
    });
    if (!created) throw new Error("CREATE_FAILED");
    res.status(201).json({ success: true, data: { ...created, currentValueMinor: created.currentValueMinor.toString() } });
  } catch (e) { console.error("Create asset:", e); fail(res, "Unable to create asset.", 500); }
}

export async function updateAsset(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  const p = assetInput.partial().refine((x) => Object.keys(x).length > 0).safeParse(req.body);
  if (!p.success) { fail(res, "Invalid asset update."); return; }
  try {
    const [updated] = await withUserContext(req.auth!.id, (tx) =>
      tx.update(assets).set({
        ...(p.data.name !== undefined ? { name: p.data.name } : {}),
        ...(p.data.type !== undefined ? { type: p.data.type } : {}),
        ...(p.data.institution !== undefined ? { institution: p.data.institution } : {}),
        ...(p.data.currentValueMinor !== undefined ? { currentValueMinor: BigInt(p.data.currentValueMinor) } : {}),
        ...(p.data.asOf !== undefined ? { asOf: p.data.asOf } : {}),
        ...(p.data.notes !== undefined ? { notes: p.data.notes } : {}),
      }).where(and(eq(assets.id, id), eq(assets.userId, req.auth!.id))).returning(),
    );
    if (!updated) { fail(res, "Asset not found.", 404); return; }
    res.json({ success: true, data: { ...updated, currentValueMinor: updated.currentValueMinor.toString() } });
  } catch (e) { console.error("Update asset:", e); fail(res, "Unable to update asset.", 500); }
}

export async function deleteAsset(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  try {
    const [deleted] = await withUserContext(req.auth!.id, (tx) => tx.delete(assets).where(and(eq(assets.id, id), eq(assets.userId, req.auth!.id))).returning({ id: assets.id }));
    if (!deleted) { fail(res, "Asset not found.", 404); return; }
    res.json({ success: true, message: "Asset deleted." });
  } catch (e) { console.error("Delete asset:", e); fail(res, "Unable to delete asset.", 500); }
}

export async function addAssetValuation(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  const p = z.object({ valueMinor: z.string().regex(/^\d{1,18}$/), asOf: date.optional() }).safeParse(req.body);
  if (!p.success) { fail(res, "Invalid valuation details."); return; }
  const asOf = p.data.asOf ?? new Date().toISOString().slice(0, 10);
  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [asset] = await tx.select({ id: assets.id }).from(assets).where(and(eq(assets.id, id), eq(assets.userId, req.auth!.id))).limit(1);
      if (!asset) return null;
      const val = BigInt(p.data.valueMinor);
      const [valuation] = await tx.insert(assetValuations).values({ assetId: id, valueMinor: val, asOf }).returning();
      await tx.update(assets).set({ currentValueMinor: val, asOf }).where(eq(assets.id, id));
      return valuation;
    });
    if (!data) { fail(res, "Asset not found.", 404); return; }
    res.status(201).json({ success: true, data: { ...data, valueMinor: data.valueMinor.toString() } });
  } catch (e) { console.error("Add valuation:", e); fail(res, "Unable to add asset valuation.", 500); }
}

// --------------------- M15: Scheduled Transactions -------------------------
const scheduledInput = z.object({
  accountId: uuid,
  name: z.string().trim().min(1).max(120),
  amountMinor: money,
  direction: z.enum(["debit", "credit"]),
  categoryId: uuid.optional(),
  frequency: z.enum(["weekly", "monthly", "yearly"]),
  dayOfMonth: z.number().int().min(1).max(31).optional(),
  nextRun: date,
  endDate: date.optional(),
  active: z.boolean().default(true),
});

export async function listScheduledTransactions(req: Request, res: Response): Promise<void> {
  try {
    const rows = await withUserContext(req.auth!.id, (tx) =>
      tx.select().from(scheduledTransactions).where(eq(scheduledTransactions.userId, req.auth!.id)).orderBy(scheduledTransactions.nextRun),
    );
    res.json({ success: true, count: rows.length, data: rows.map((r) => ({ ...r, amountMinor: r.amountMinor.toString() })) });
  } catch (e) { console.error("List scheduled:", e); fail(res, "Unable to fetch scheduled transactions.", 500); }
}

export async function createScheduledTransaction(req: Request, res: Response): Promise<void> {
  const p = scheduledInput.safeParse(req.body);
  if (!p.success) { fail(res, "Invalid scheduled transaction details."); return; }
  try {
    const [created] = await withUserContext(req.auth!.id, async (tx) => {
      const [acc] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, p.data.accountId), eq(accounts.userId, req.auth!.id))).limit(1);
      if (!acc) throw new Error("ACCOUNT_NOT_FOUND");
      return tx.insert(scheduledTransactions).values({
        userId: req.auth!.id,
        accountId: p.data.accountId,
        name: p.data.name,
        amountMinor: BigInt(p.data.amountMinor),
        direction: p.data.direction,
        categoryId: p.data.categoryId ?? null,
        frequency: p.data.frequency,
        dayOfMonth: p.data.dayOfMonth ?? null,
        nextRun: p.data.nextRun,
        endDate: p.data.endDate ?? null,
        active: p.data.active,
      }).returning();
    });
    if (!created) throw new Error("CREATE_FAILED");
    res.status(201).json({ success: true, data: { ...created, amountMinor: created.amountMinor.toString() } });
  } catch (e) {
    if (e instanceof Error && e.message === "ACCOUNT_NOT_FOUND") { fail(res, "Account not found.", 404); return; }
    console.error("Create scheduled:", e); fail(res, "Unable to create scheduled transaction.", 500);
  }
}

export async function updateScheduledTransaction(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  const p = scheduledInput.partial().refine((x) => Object.keys(x).length > 0).safeParse(req.body);
  if (!p.success) { fail(res, "Invalid scheduled transaction update."); return; }
  try {
    const [updated] = await withUserContext(req.auth!.id, (tx) =>
      tx.update(scheduledTransactions).set({
        ...(p.data.name !== undefined ? { name: p.data.name } : {}),
        ...(p.data.amountMinor !== undefined ? { amountMinor: BigInt(p.data.amountMinor) } : {}),
        ...(p.data.direction !== undefined ? { direction: p.data.direction } : {}),
        ...(p.data.frequency !== undefined ? { frequency: p.data.frequency } : {}),
        ...(p.data.nextRun !== undefined ? { nextRun: p.data.nextRun } : {}),
        ...(p.data.active !== undefined ? { active: p.data.active } : {}),
      }).where(and(eq(scheduledTransactions.id, id), eq(scheduledTransactions.userId, req.auth!.id))).returning(),
    );
    if (!updated) { fail(res, "Scheduled transaction not found.", 404); return; }
    res.json({ success: true, data: { ...updated, amountMinor: updated.amountMinor.toString() } });
  } catch (e) { console.error("Update scheduled:", e); fail(res, "Unable to update scheduled transaction.", 500); }
}

export async function deleteScheduledTransaction(req: Request, res: Response): Promise<void> {
  const id = idParam(req, res); if (!id) return;
  try {
    const [deleted] = await withUserContext(req.auth!.id, (tx) => tx.delete(scheduledTransactions).where(and(eq(scheduledTransactions.id, id), eq(scheduledTransactions.userId, req.auth!.id))).returning({ id: scheduledTransactions.id }));
    if (!deleted) { fail(res, "Scheduled transaction not found.", 404); return; }
    res.json({ success: true, message: "Scheduled transaction deleted." });
  } catch (e) { console.error("Delete scheduled:", e); fail(res, "Unable to delete scheduled transaction.", 500); }
}
