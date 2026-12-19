import type { Request, Response } from "express";
import { and, asc, desc, eq, gte, ilike, isNull, lt, lte, notExists, or } from "drizzle-orm";
import { z } from "zod";
import { withUserContext } from "../../db/with-user-context.js";
import {
  accounts,
  anomalies,
  assets,
  budgets,
  categories,
  forecasts,
  goals,
  insights,
  loans,
  netWorthSnapshots,
  notifications,
  recurringSeries,
  transactionSplits,
  transactions,
  userProfiles,
} from "../../db/schema/index.js";
import {
  calculateFinancialHealthScore,
  calculateSavingsRatePercent,
  csvEscapeCell,
  groupTopCategoriesWithOthers,
} from "./analytics-calculations.js";
import { computeMonthlySpendForecast } from "./forecast-calculations.js";
import { detectAnomalyCandidates } from "./anomaly-calculations.js";
import { calculateBudgetPaceAndProjection } from "../budgets/budget-calculations.js";

const sendError = (res: Response, message: string, status = 400): void => { res.status(status).json({ success: false, message }); };
const monthStart = (date: Date): string => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-01`;

const normalizeEndDate = (rawTo: Date | undefined, rawQueryTo: unknown, fallback: Date): Date => {
  if (!rawTo) return fallback;
  if (typeof rawQueryTo === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawQueryTo.trim())) {
    return new Date(`${rawQueryTo.trim()}T23:59:59.999Z`);
  }
  return rawTo;
};

const analyticsQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  accountId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
});

export async function getFinancialOverview(req: Request, res: Response): Promise<void> {
  const parsed = analyticsQuerySchema.safeParse(req.query);
  if (!parsed.success) { sendError(res, "Invalid analytics filter parameters."); return; }
  try {
    const now = new Date();
    const start = parsed.data.from ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = normalizeEndDate(parsed.data.to, req.query.to, now);
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const conditions = [
        eq(transactions.userId, req.auth!.id),
        eq(transactions.isTransfer, false),
        gte(transactions.occurredAt, start),
        lte(transactions.occurredAt, end),
        isNull(transactions.deletedAt),
      ];
      if (parsed.data.accountId) conditions.push(eq(transactions.accountId, parsed.data.accountId));
      if (parsed.data.categoryId) conditions.push(eq(transactions.categoryId, parsed.data.categoryId));

      const rows = await tx.select({
        amountMinor: transactions.amountMinor,
        direction: transactions.direction,
        occurredAt: transactions.occurredAt,
        categoryId: transactions.categoryId,
        currency: transactions.currency,
      }).from(transactions).where(and(...conditions));

      const ownedAccounts = await tx
        .select({ id: accounts.id, openingBalanceMinor: accounts.openingBalanceMinor, currency: accounts.currency, isLiability: accounts.isLiability })
        .from(accounts)
        .where(and(eq(accounts.userId, req.auth!.id), isNull(accounts.archivedAt)));
      const allAccountTxns = await tx
        .select({ accountId: transactions.accountId, amountMinor: transactions.amountMinor, direction: transactions.direction, currency: transactions.currency })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), isNull(transactions.deletedAt)));

      const netWorthByCurrency = new Map<string, bigint>();
      for (const acc of ownedAccounts) {
        const cur = acc.currency.trim();
        let bal = acc.openingBalanceMinor;
        for (const t of allAccountTxns) {
          if (t.accountId !== acc.id || t.currency.trim() !== cur) continue;
          if (acc.isLiability) bal += t.direction === "debit" ? t.amountMinor : -t.amountMinor;
          else bal += t.direction === "credit" ? t.amountMinor : -t.amountMinor;
        }
        netWorthByCurrency.set(cur, (netWorthByCurrency.get(cur) ?? 0n) + (acc.isLiability ? -bal : bal));
      }

      const monthly = new Map<string, { currency: string; month: string; incomeMinor: bigint; expenseMinor: bigint; count: number }>();
      const currencyTotals = new Map<string, { incomeMinor: bigint; expenseMinor: bigint; count: number }>();
      const categoryTotals = new Map<string, { currency: string; categoryId: string; expenseMinor: bigint }>();
      for (const row of rows) {
        const currency = row.currency.trim();
        const month = monthStart(row.occurredAt);
        const key = `${currency}:${month}`;
        const bucket = monthly.get(key) ?? { currency, month, incomeMinor: 0n, expenseMinor: 0n, count: 0 };
        const totals = currencyTotals.get(currency) ?? { incomeMinor: 0n, expenseMinor: 0n, count: 0 };
        if (row.direction === "credit") { bucket.incomeMinor += row.amountMinor; totals.incomeMinor += row.amountMinor; }
        else {
          bucket.expenseMinor += row.amountMinor; totals.expenseMinor += row.amountMinor;
          if (row.categoryId) {
            const categoryKey = `${currency}:${row.categoryId}`;
            const category = categoryTotals.get(categoryKey) ?? { currency, categoryId: row.categoryId, expenseMinor: 0n };
            category.expenseMinor += row.amountMinor; categoryTotals.set(categoryKey, category);
          }
        }
        bucket.count += 1; totals.count += 1; monthly.set(key, bucket); currencyTotals.set(currency, totals);
      }
      const monthlyData = [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month) || a.currency.localeCompare(b.currency)).map((value) => ({
        currency: value.currency,
        month: value.month,
        incomeMinor: value.incomeMinor.toString(),
        expenseMinor: value.expenseMinor.toString(),
        netMinor: (value.incomeMinor - value.expenseMinor).toString(),
        savingsRatePercent: calculateSavingsRatePercent(value.incomeMinor, value.expenseMinor),
        transactionCount: value.count,
      }));
      const totalsData = [...currencyTotals.entries()].map(([currency, value]) => ({
        currency,
        incomeMinor: value.incomeMinor.toString(),
        expenseMinor: value.expenseMinor.toString(),
        netMinor: (value.incomeMinor - value.expenseMinor).toString(),
        savingsRatePercent: calculateSavingsRatePercent(value.incomeMinor, value.expenseMinor),
        netWorthMinor: (netWorthByCurrency.get(currency) ?? 0n).toString(),
        transactionCount: value.count,
      }));
      const topCategories = [...categoryTotals.values()].sort((a, b) => a.currency.localeCompare(b.currency) || (a.expenseMinor > b.expenseMinor ? -1 : a.expenseMinor < b.expenseMinor ? 1 : 0)).map((value) => ({ currency: value.currency, categoryId: value.categoryId, expenseMinor: value.expenseMinor.toString() }));
      return {
        range: { from: start.toISOString(), to: end.toISOString() },
        transactionCount: rows.length,
        currencies: totalsData,
        monthly: monthlyData,
        topCategories,
      };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Financial overview:", error); sendError(res, "Unable to calculate financial overview.", 500); }
}

export async function getCategoryBreakdown(req: Request, res: Response): Promise<void> {
  const parsed = analyticsQuerySchema.safeParse(req.query);
  if (!parsed.success) { sendError(res, "Invalid filter parameters."); return; }
  try {
    const now = new Date();
    const start = parsed.data.from ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = normalizeEndDate(parsed.data.to, req.query.to, now);
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";
      const allCats = await tx.select({ id: categories.id, name: categories.name }).from(categories);
      const catNames = new Map(allCats.map((c) => [c.id, c.name]));

      const baseConds = [
        eq(transactions.userId, req.auth!.id),
        eq(transactions.currency, currency),
        eq(transactions.direction, "debit"),
        eq(transactions.isTransfer, false),
        isNull(transactions.deletedAt),
        gte(transactions.occurredAt, start),
        lte(transactions.occurredAt, end),
      ];
      if (parsed.data.accountId) baseConds.push(eq(transactions.accountId, parsed.data.accountId));

      const normalRows = await tx
        .select({ categoryId: transactions.categoryId, amountMinor: transactions.amountMinor })
        .from(transactions)
        .where(and(...baseConds, notExists(tx.select({ id: transactionSplits.id }).from(transactionSplits).where(eq(transactionSplits.transactionId, transactions.id)))));

      const splitRows = await tx
        .select({ categoryId: transactionSplits.categoryId, amountMinor: transactionSplits.amountMinor })
        .from(transactionSplits)
        .innerJoin(transactions, eq(transactionSplits.transactionId, transactions.id))
        .where(and(...baseConds));

      const grouped = new Map<string, { categoryId: string; categoryName: string; expenseMinor: bigint; count: number }>();
      const addRow = (categoryId: string | null, amount: bigint) => {
        const key = categoryId ?? "__uncategorized__";
        const name = categoryId ? (catNames.get(categoryId) ?? "Uncategorized") : "Uncategorized";
        const entry = grouped.get(key) ?? { categoryId: key, categoryName: name, expenseMinor: 0n, count: 0 };
        entry.expenseMinor += amount;
        entry.count += 1;
        grouped.set(key, entry);
      };
      for (const r of normalRows) addRow(r.categoryId, r.amountMinor);
      for (const s of splitRows) addRow(s.categoryId, s.amountMinor);

      return {
        currency,
        range: { from: start.toISOString(), to: end.toISOString() },
        ...groupTopCategoriesWithOthers([...grouped.values()], 8),
      };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Category breakdown:", error); sendError(res, "Unable to calculate category breakdown.", 500); }
}

export async function getSpendingTrends(req: Request, res: Response): Promise<void> {
  try {
    const now = new Date();
    const currentMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const prevMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const yoyStart = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1));
    const yoyEnd = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth() + 1, 1));

    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";
      const rows = await tx
        .select({ amountMinor: transactions.amountMinor, direction: transactions.direction, occurredAt: transactions.occurredAt })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), eq(transactions.isTransfer, false), gte(transactions.occurredAt, yoyStart), lt(transactions.occurredAt, nextMonthStart), isNull(transactions.deletedAt)));

      const sumRange = (start: Date, end: Date) => {
        let incomeMinor = 0n;
        let expenseMinor = 0n;
        for (const r of rows) {
          if (r.occurredAt >= start && r.occurredAt < end) {
            if (r.direction === "credit") incomeMinor += r.amountMinor;
            else expenseMinor += r.amountMinor;
          }
        }
        return { incomeMinor, expenseMinor };
      };

      const current = sumRange(currentMonthStart, nextMonthStart);
      const previous = sumRange(prevMonthStart, currentMonthStart);
      const lastYear = sumRange(yoyStart, yoyEnd);

      const pctDelta = (cur: bigint, base: bigint) =>
        base > 0n ? Number(((cur - base) * 10000n) / base) / 100 : null;

      const monthlyMap = new Map<string, { month: string; incomeMinor: bigint; expenseMinor: bigint }>();
      for (const r of rows) {
        const m = monthStart(r.occurredAt);
        const bucket = monthlyMap.get(m) ?? { month: m, incomeMinor: 0n, expenseMinor: 0n };
        if (r.direction === "credit") bucket.incomeMinor += r.amountMinor;
        else bucket.expenseMinor += r.amountMinor;
        monthlyMap.set(m, bucket);
      }

      return {
        currency,
        mom: {
          currentMonth: currentMonthStart.toISOString().slice(0, 10),
          previousMonth: prevMonthStart.toISOString().slice(0, 10),
          expenseCurrentMinor: current.expenseMinor.toString(),
          expensePreviousMinor: previous.expenseMinor.toString(),
          expenseDeltaMinor: (current.expenseMinor - previous.expenseMinor).toString(),
          expenseDeltaPercent: pctDelta(current.expenseMinor, previous.expenseMinor),
          incomeCurrentMinor: current.incomeMinor.toString(),
          incomePreviousMinor: previous.incomeMinor.toString(),
          incomeDeltaPercent: pctDelta(current.incomeMinor, previous.incomeMinor),
        },
        yoy: {
          currentMonth: currentMonthStart.toISOString().slice(0, 10),
          lastYearMonth: yoyStart.toISOString().slice(0, 10),
          expenseCurrentMinor: current.expenseMinor.toString(),
          expenseLastYearMinor: lastYear.expenseMinor.toString(),
          expenseDeltaMinor: (current.expenseMinor - lastYear.expenseMinor).toString(),
          expenseDeltaPercent: pctDelta(current.expenseMinor, lastYear.expenseMinor),
        },
        monthlySeries: [...monthlyMap.values()].sort((a, b) => a.month.localeCompare(b.month)).map((m) => ({
          month: m.month,
          incomeMinor: m.incomeMinor.toString(),
          expenseMinor: m.expenseMinor.toString(),
          netMinor: (m.incomeMinor - m.expenseMinor).toString(),
        })),
      };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Spending trends:", error); sendError(res, "Unable to calculate spending trends.", 500); }
}

export async function getDailySpendHeatmap(req: Request, res: Response): Promise<void> {
  const daysParam = z.coerce.number().int().min(7).max(365).default(90).safeParse(req.query.days ?? 90);
  if (!daysParam.success) { sendError(res, "Days must be between 7 and 365."); return; }
  try {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysParam.data + 1));
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";
      const rows = await tx
        .select({ amountMinor: transactions.amountMinor, direction: transactions.direction, occurredAt: transactions.occurredAt })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), eq(transactions.isTransfer, false), gte(transactions.occurredAt, start), isNull(transactions.deletedAt)));

      const byDay = new Map<string, { expenseMinor: bigint; incomeMinor: bigint; count: number }>();
      for (const r of rows) {
        const day = r.occurredAt.toISOString().slice(0, 10);
        const entry = byDay.get(day) ?? { expenseMinor: 0n, incomeMinor: 0n, count: 0 };
        if (r.direction === "debit") entry.expenseMinor += r.amountMinor;
        else entry.incomeMinor += r.amountMinor;
        entry.count += 1;
        byDay.set(day, entry);
      }

      const maxExpense = [...byDay.values()].reduce((m, x) => (x.expenseMinor > m ? x.expenseMinor : m), 0n);
      const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, val]) => {
        let intensity = 0;
        if (val.expenseMinor > 0n && maxExpense > 0n) {
          const ratio = Number((val.expenseMinor * 100n) / maxExpense);
          intensity = ratio >= 75 ? 4 : ratio >= 50 ? 3 : ratio >= 25 ? 2 : 1;
        }
        return {
          date,
          expenseMinor: val.expenseMinor.toString(),
          incomeMinor: val.incomeMinor.toString(),
          transactionCount: val.count,
          intensity,
        };
      });
      return { currency, daysWindow: daysParam.data, maxDailyExpenseMinor: maxExpense.toString(), days };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Daily spend heatmap:", error); sendError(res, "Unable to generate daily spend heatmap.", 500); }
}

export async function getTopMerchantsAndPatterns(req: Request, res: Response): Promise<void> {
  const parsed = analyticsQuerySchema.safeParse(req.query);
  if (!parsed.success) { sendError(res, "Invalid filter parameters."); return; }
  try {
    const now = new Date();
    const start = parsed.data.from ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1));
    const end = normalizeEndDate(parsed.data.to, req.query.to, now);
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";
      const rows = await tx
        .select({ id: transactions.id, merchantName: transactions.merchantName, rawDescription: transactions.rawDescription, amountMinor: transactions.amountMinor, occurredAt: transactions.occurredAt })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), eq(transactions.direction, "debit"), eq(transactions.isTransfer, false), gte(transactions.occurredAt, start), lte(transactions.occurredAt, end), isNull(transactions.deletedAt)));

      const merchantMap = new Map<string, { merchant: string; totalMinor: bigint; count: number }>();
      const weekdayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
      const weekdayTotals = weekdayLabels.map((day, index) => ({ dayIndex: index, day, totalMinor: 0n, count: 0 }));

      for (const r of rows) {
        const label = (r.merchantName || r.rawDescription).trim().slice(0, 80);
        const key = label.toLowerCase();
        const m = merchantMap.get(key) ?? { merchant: label, totalMinor: 0n, count: 0 };
        m.totalMinor += r.amountMinor;
        m.count += 1;
        merchantMap.set(key, m);

        const dow = r.occurredAt.getUTCDay();
        const bucket = weekdayTotals[dow]!;
        bucket.totalMinor += r.amountMinor;
        bucket.count += 1;
      }

      const topMerchants = [...merchantMap.values()]
        .sort((a, b) => (a.totalMinor > b.totalMinor ? -1 : a.totalMinor < b.totalMinor ? 1 : 0))
        .slice(0, 10)
        .map((m) => ({ merchant: m.merchant, totalMinor: m.totalMinor.toString(), transactionCount: m.count }));

      const largestTransactions = [...rows]
        .sort((a, b) => (a.amountMinor > b.amountMinor ? -1 : a.amountMinor < b.amountMinor ? 1 : 0))
        .slice(0, 10)
        .map((r) => ({ id: r.id, merchant: r.merchantName || r.rawDescription, amountMinor: r.amountMinor.toString(), occurredAt: r.occurredAt.toISOString() }));

      return {
        currency,
        range: { from: start.toISOString(), to: end.toISOString() },
        topMerchants,
        largestTransactions,
        weekdayPattern: weekdayTotals.map((w) => ({ day: w.day, totalMinor: w.totalMinor.toString(), transactionCount: w.count })),
      };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Top merchants:", error); sendError(res, "Unable to calculate merchant analytics.", 500); }
}

export async function getFinancialHealthScore(req: Request, res: Response): Promise<void> {
  try {
    const now = new Date();
    const curMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const curMonthStr = curMonthStart.toISOString().slice(0, 10);
    const threeMonthsAgoStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1));

    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [profile] = await tx.select({ currency: userProfiles.currency, monthlyIncomeMinor: userProfiles.monthlyIncomeMinor }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";

      const accts = await tx.select({ id: accounts.id, type: accounts.type, openingBalanceMinor: accounts.openingBalanceMinor, isLiability: accounts.isLiability, currency: accounts.currency }).from(accounts).where(and(eq(accounts.userId, req.auth!.id), eq(accounts.currency, currency), isNull(accounts.archivedAt)));
      const allTxns = await tx.select({ id: transactions.id, accountId: transactions.accountId, categoryId: transactions.categoryId, amountMinor: transactions.amountMinor, direction: transactions.direction, isTransfer: transactions.isTransfer, occurredAt: transactions.occurredAt }).from(transactions).where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), isNull(transactions.deletedAt)));

      let liquidBalanceMinor = 0n;
      for (const acc of accts) {
        if (acc.isLiability || !["bank", "wallet", "cash"].includes(acc.type)) continue;
        let bal = acc.openingBalanceMinor;
        for (const t of allTxns) {
          if (t.accountId !== acc.id) continue;
          bal += t.direction === "credit" ? t.amountMinor : -t.amountMinor;
        }
        liquidBalanceMinor += bal;
      }
      if (liquidBalanceMinor < 0n) liquidBalanceMinor = 0n;

      let curIncome = 0n;
      let curExpense = 0n;
      const monthSums = new Map<string, bigint>();
      for (const t of allTxns) {
        if (t.isTransfer) continue;
        if (t.occurredAt >= curMonthStart) {
          if (t.direction === "credit") curIncome += t.amountMinor;
          else curExpense += t.amountMinor;
        }
        if (t.direction === "debit" && t.occurredAt >= threeMonthsAgoStart && t.occurredAt < curMonthStart) {
          const ym = t.occurredAt.toISOString().slice(0, 7);
          monthSums.set(ym, (monthSums.get(ym) ?? 0n) + t.amountMinor);
        }
      }

      const priorMonths: [bigint, bigint, bigint] = [0n, 0n, 0n];
      for (let i = 1; i <= 3; i += 1) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        priorMonths[i - 1] = monthSums.get(d.toISOString().slice(0, 7)) ?? 0n;
      }
      const avgMonthlyExpenseMinor = (priorMonths[0] + priorMonths[1] + priorMonths[2]) / 3n;

      const curBudgets = await tx.select({ categoryId: budgets.categoryId, limitMinor: budgets.limitMinor }).from(budgets).where(and(eq(budgets.userId, req.auth!.id), eq(budgets.period, "monthly"), eq(budgets.month, curMonthStr)));
      let budgetsWithinLimit = 0;
      for (const b of curBudgets) {
        const spent = allTxns
          .filter((t) => !t.isTransfer && t.direction === "debit" && t.occurredAt >= curMonthStart && (b.categoryId === null || t.categoryId === b.categoryId))
          .reduce((s, t) => s + t.amountMinor, 0n);
        if (spent <= b.limitMinor) budgetsWithinLimit += 1;
      }

      const userLoans = await tx.select({ emiMinor: loans.emiMinor }).from(loans).where(eq(loans.userId, req.auth!.id));
      const monthlyDebtMinor = userLoans.reduce((sum, l) => sum + l.emiMinor, 0n);

      const effectiveMonthlyIncome = curIncome > 0n ? curIncome : (profile?.monthlyIncomeMinor ?? 0n);
      const health = calculateFinancialHealthScore({
        monthlyIncomeMinor: effectiveMonthlyIncome,
        monthlyExpenseMinor: curExpense,
        budgetsTotal: curBudgets.length,
        budgetsWithinLimit,
        liquidBalanceMinor,
        avgMonthlyExpenseMinor,
        monthlyDebtAndCardDueMinor: monthlyDebtMinor,
        last3MonthsExpensesMinor: priorMonths,
      });

      return { currency, month: curMonthStr, ...health };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Health score:", error); sendError(res, "Unable to calculate financial health score.", 500); }
}

export async function exportAnalyticsCsv(req: Request, res: Response): Promise<void> {
  const parsed = analyticsQuerySchema.safeParse(req.query);
  if (!parsed.success) { sendError(res, "Invalid export filters."); return; }
  try {
    const now = new Date();
    const start = parsed.data.from ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const end = normalizeEndDate(parsed.data.to, req.query.to, now);
    const rows = await withUserContext(req.auth!.id, async (tx) => {
      const catList = await tx.select({ id: categories.id, name: categories.name }).from(categories);
      const catMap = new Map(catList.map((c) => [c.id, c.name]));
      const txns = await tx
        .select({ occurredAt: transactions.occurredAt, direction: transactions.direction, amountMinor: transactions.amountMinor, currency: transactions.currency, merchantName: transactions.merchantName, rawDescription: transactions.rawDescription, categoryId: transactions.categoryId, isTransfer: transactions.isTransfer })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), gte(transactions.occurredAt, start), lte(transactions.occurredAt, end), isNull(transactions.deletedAt)))
        .orderBy(desc(transactions.occurredAt))
        .limit(10000);
      return txns.map((t) => ({
        date: t.occurredAt.toISOString(),
        direction: t.direction,
        amount: (Number(t.amountMinor) / 100).toFixed(2),
        currency: t.currency.trim(),
        merchant: t.merchantName ?? "",
        description: t.rawDescription,
        category: t.categoryId ? (catMap.get(t.categoryId) ?? "Uncategorized") : "Uncategorized",
        isTransfer: t.isTransfer ? "true" : "false",
      }));
    });

    const header = ["Date", "Direction", "Amount", "Currency", "Merchant", "Description", "Category", "IsTransfer"].join(",");
    const lines = rows.map((r) =>
      [r.date, r.direction, r.amount, r.currency, r.merchant, r.description, r.category, r.isTransfer].map(csvEscapeCell).join(","),
    );
    const csv = [header, ...lines].join("\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="finpilot-report-${start.toISOString().slice(0, 10)}.csv"`);
    res.status(200).send(csv);
  } catch (error) { console.error("Export CSV:", error); sendError(res, "Unable to export analytics CSV.", 500); }
}

export async function listInsights(req: Request, res: Response): Promise<void> {
  try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(insights).where(eq(insights.userId, req.auth!.id)).orderBy(desc(insights.rankScore), desc(insights.createdAt)).limit(100)); res.json({ success: true, count: data.length, data: data.map((x) => ({ ...x, impactMinor: x.impactMinor?.toString() ?? null })) }); }
  catch (error) { console.error(error); sendError(res, "Unable to fetch insights.", 500); }
}

export async function markInsightSeen(req: Request, res: Response): Promise<void> {
  const id = z.string().uuid().safeParse(req.params.id); if (!id.success) { sendError(res, "Invalid insight ID."); return; }
  try { const [item] = await withUserContext(req.auth!.id, (tx) => tx.update(insights).set({ seenAt: new Date() }).where(and(eq(insights.id, id.data), eq(insights.userId, req.auth!.id))).returning({ id: insights.id, seenAt: insights.seenAt })); if (!item) { sendError(res, "Insight not found.", 404); return; } res.json({ success: true, data: item }); }
  catch (error) { console.error(error); sendError(res, "Unable to update insight.", 500); }
}

export async function generateMonthlyForecast(req: Request, res: Response): Promise<void> {
  const body = z.object({
    horizon: z.coerce.number().int().min(1).max(3).default(1),
    includeCategories: z.boolean().default(true),
  }).safeParse(req.body ?? {});
  if (!body.success) { sendError(res, "Invalid forecast parameters."); return; }

  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const now = new Date();
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";

      const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const historyMonths = 15;
      const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - historyMonths, 1));
      const rows = await tx
        .select({ amountMinor: transactions.amountMinor, occurredAt: transactions.occurredAt, categoryId: transactions.categoryId })
        .from(transactions)
        .where(and(
          eq(transactions.userId, req.auth!.id),
          eq(transactions.direction, "debit"),
          eq(transactions.isTransfer, false),
          eq(transactions.currency, currency),
          gte(transactions.occurredAt, start),
          lt(transactions.occurredAt, end),
          isNull(transactions.deletedAt),
        ));

      const monthKeys: string[] = [];
      for (let i = historyMonths; i >= 1; i -= 1) {
        monthKeys.push(monthStart(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
      }

      const overallMap = new Map<string, bigint>();
      const byCategoryMap = new Map<string, Map<string, bigint>>();
      for (const row of rows) {
        const m = monthStart(row.occurredAt);
        overallMap.set(m, (overallMap.get(m) ?? 0n) + row.amountMinor);
        if (row.categoryId) {
          const catSeries = byCategoryMap.get(row.categoryId) ?? new Map<string, bigint>();
          catSeries.set(m, (catSeries.get(m) ?? 0n) + row.amountMinor);
          byCategoryMap.set(row.categoryId, catSeries);
        }
      }

      const upsertForecast = async (categoryId: string | null, targetMonth: string, point: ReturnType<typeof computeMonthlySpendForecast>) => {
        const cond = categoryId === null
          ? and(eq(forecasts.userId, req.auth!.id), eq(forecasts.targetMonth, targetMonth), isNull(forecasts.categoryId))
          : and(eq(forecasts.userId, req.auth!.id), eq(forecasts.targetMonth, targetMonth), eq(forecasts.categoryId, categoryId));
        const [existing] = await tx.select({ id: forecasts.id }).from(forecasts).where(cond).limit(1);
        if (existing) {
          const [updated] = await tx.update(forecasts).set({
            yhatMinor: point.yhatMinor,
            lowerMinor: point.lowerMinor,
            upperMinor: point.upperMinor,
            model: point.model,
            modelVersion: point.modelVersion,
          }).where(eq(forecasts.id, existing.id)).returning();
          return updated!;
        }
        const [saved] = await tx.insert(forecasts).values({
          userId: req.auth!.id,
          categoryId,
          targetMonth,
          yhatMinor: point.yhatMinor,
          lowerMinor: point.lowerMinor,
          upperMinor: point.upperMinor,
          model: point.model,
          modelVersion: point.modelVersion,
        }).returning();
        return saved!;
      };

      const overallHistory = monthKeys.map((m) => overallMap.get(m) ?? 0n);
      const savedOverall: Array<Record<string, unknown>> = [];
      let primaryPoint: ReturnType<typeof computeMonthlySpendForecast> | null = null;
      for (let h = 1; h <= body.data.horizon; h += 1) {
        const targetMonth = monthStart(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + h, 1)));
        const point = computeMonthlySpendForecast(overallHistory, h);
        if (h === 1) primaryPoint = point;
        const row = await upsertForecast(null, targetMonth, point);
        savedOverall.push({
          ...row,
          currency,
          yhatMinor: row.yhatMinor.toString(),
          lowerMinor: row.lowerMinor?.toString() ?? null,
          upperMinor: row.upperMinor?.toString() ?? null,
          backtestMape: point.backtestMape,
          baselineMape: point.baselineMape,
        });
      }

      const categoryForecasts: Array<Record<string, unknown>> = [];
      if (body.data.includeCategories) {
        const topCategories = [...byCategoryMap.entries()]
          .map(([categoryId, mMap]) => ({
            categoryId,
            total: [...mMap.values()].reduce((s, v) => s + v, 0n),
            mMap,
          }))
          .sort((a, b) => (a.total > b.total ? -1 : a.total < b.total ? 1 : 0))
          .slice(0, 8);

        for (const cat of topCategories) {
          const hist = monthKeys.map((m) => cat.mMap.get(m) ?? 0n);
          const targetMonth = monthStart(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)));
          const point = computeMonthlySpendForecast(hist, 1);
          const row = await upsertForecast(cat.categoryId, targetMonth, point);
          categoryForecasts.push({
            ...row,
            currency,
            yhatMinor: row.yhatMinor.toString(),
            lowerMinor: row.lowerMinor?.toString() ?? null,
            upperMinor: row.upperMinor?.toString() ?? null,
            backtestMape: point.backtestMape,
          });
        }
      }

      return {
        primary: savedOverall[0] ?? null,
        overall: savedOverall,
        categories: categoryForecasts,
        modelInfo: primaryPoint ? { model: primaryPoint.model, backtestMape: primaryPoint.backtestMape, baselineMape: primaryPoint.baselineMape } : null,
      };
    });

    res.status(201).json({ success: true, data: data.primary, meta: { overall: data.overall, categories: data.categories, modelInfo: data.modelInfo } });
  } catch (error) { console.error("Generate forecast:", error); sendError(res, "Unable to generate forecast.", 500); }
}

export async function getCurrentMonthProjection(req: Request, res: Response): Promise<void> {
  try {
    const now = new Date();
    const curMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const nextMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const curMonthStr = monthStart(curMonthStart);
    const todayIso = now.toISOString().slice(0, 10);
    const nextMonthIso = nextMonthStart.toISOString().slice(0, 10);

    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";

      const curTxns = await tx
        .select({ amountMinor: transactions.amountMinor, direction: transactions.direction, isTransfer: transactions.isTransfer })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), gte(transactions.occurredAt, curMonthStart), lt(transactions.occurredAt, nextMonthStart), isNull(transactions.deletedAt)));

      const spentSoFarMinor = curTxns.filter((t) => t.direction === "debit" && !t.isTransfer).reduce((s, t) => s + t.amountMinor, 0n);

      const recurring = await tx
        .select({ avgAmountMinor: recurringSeries.avgAmountMinor, nextExpected: recurringSeries.nextExpected, kind: recurringSeries.kind, status: recurringSeries.status })
        .from(recurringSeries)
        .where(eq(recurringSeries.userId, req.auth!.id));

      let upcomingRecurringBillsMinor = 0n;
      let expectedSalaryMinor = 0n;
      for (const r of recurring) {
        if (r.status === "dismissed" || r.status === "ended") continue;
        if (!r.nextExpected || r.nextExpected <= todayIso || r.nextExpected >= nextMonthIso) continue;
        if (r.kind === "salary") expectedSalaryMinor += r.avgAmountMinor;
        else upcomingRecurringBillsMinor += r.avgAmountMinor;
      }

      const monthBudgets = await tx
        .select({ categoryId: budgets.categoryId, limitMinor: budgets.limitMinor })
        .from(budgets)
        .where(and(eq(budgets.userId, req.auth!.id), eq(budgets.period, "monthly"), eq(budgets.month, curMonthStr)));
      const overallBudget = monthBudgets.find((b) => b.categoryId === null);
      const budgetLimitMinor = overallBudget
        ? overallBudget.limitMinor
        : monthBudgets.reduce((s, b) => s + b.limitMinor, 0n);

      const pace = calculateBudgetPaceAndProjection({
        effectiveLimitMinor: budgetLimitMinor > 0n ? budgetLimitMinor : 1n,
        spentMinor: spentSoFarMinor,
        periodStart: curMonthStart,
        periodEnd: nextMonthStart,
        now,
        upcomingRecurringMinor: upcomingRecurringBillsMinor,
      });

      const projectedOverBudgetMinor = budgetLimitMinor > 0n && pace.projectedMinor > budgetLimitMinor
        ? pace.projectedMinor - budgetLimitMinor
        : 0n;

      // Liquid balance + cash-flow low-balance check (FR-8.5)
      const accts = await tx.select({ id: accounts.id, type: accounts.type, openingBalanceMinor: accounts.openingBalanceMinor, isLiability: accounts.isLiability }).from(accounts).where(and(eq(accounts.userId, req.auth!.id), eq(accounts.currency, currency), isNull(accounts.archivedAt)));
      const liquidIds = new Set(accts.filter((a) => !a.isLiability && ["bank", "wallet", "cash"].includes(a.type)).map((a) => a.id));
      let liquidBalanceMinor = accts.filter((a) => liquidIds.has(a.id)).reduce((s, a) => s + a.openingBalanceMinor, 0n);
      const allLiquidTxns = await tx.select({ accountId: transactions.accountId, amountMinor: transactions.amountMinor, direction: transactions.direction }).from(transactions).where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), isNull(transactions.deletedAt)));
      for (const t of allLiquidTxns) {
        if (!liquidIds.has(t.accountId)) continue;
        liquidBalanceMinor += t.direction === "credit" ? t.amountMinor : -t.amountMinor;
      }

      const remainingProjectedSpendMinor = pace.projectedMinor > spentSoFarMinor ? pace.projectedMinor - spentSoFarMinor : 0n;
      const projectedEndBalanceMinor = liquidBalanceMinor + expectedSalaryMinor - remainingProjectedSpendMinor;

      return {
        currency,
        month: curMonthStr,
        spentSoFarMinor: spentSoFarMinor.toString(),
        upcomingRecurringBillsMinor: upcomingRecurringBillsMinor.toString(),
        expectedSalaryMinor: expectedSalaryMinor.toString(),
        projectedEndOfMonthSpendMinor: pace.projectedMinor.toString(),
        budgetLimitMinor: budgetLimitMinor > 0n ? budgetLimitMinor.toString() : null,
        projectedOverBudgetMinor: projectedOverBudgetMinor.toString(),
        isProjectedOverBudget: projectedOverBudgetMinor > 0n,
        liquidBalanceMinor: liquidBalanceMinor.toString(),
        projectedEndBalanceMinor: projectedEndBalanceMinor.toString(),
        lowBalanceWarning: projectedEndBalanceMinor < 0n,
      };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Month projection:", error); sendError(res, "Unable to compute month-end projection.", 500); }
}

export async function listForecasts(req: Request, res: Response): Promise<void> {
  try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(forecasts).where(eq(forecasts.userId, req.auth!.id)).orderBy(desc(forecasts.targetMonth)).limit(36)); res.json({ success: true, count: data.length, data: data.map((x) => ({ ...x, yhatMinor: x.yhatMinor.toString(), lowerMinor: x.lowerMinor?.toString() ?? null, upperMinor: x.upperMinor?.toString() ?? null })) }); }
  catch (error) { console.error(error); sendError(res, "Unable to fetch forecasts.", 500); }
}

export async function listAnomalies(req: Request, res: Response): Promise<void> {
  try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(anomalies).where(eq(anomalies.userId, req.auth!.id)).orderBy(desc(anomalies.createdAt)).limit(100)); res.json({ success: true, count: data.length, data }); }
  catch (error) { console.error(error); sendError(res, "Unable to fetch anomalies.", 500); }
}

export async function updateAnomalyFeedback(req: Request, res: Response): Promise<void> {
  const id = z.string().uuid().safeParse(req.params.id); const body = z.object({ status: z.enum(["open", "reviewed", "dismissed", "confirmed"]), userFeedback: z.string().trim().max(1000).optional() }).safeParse(req.body);
  if (!id.success || !body.success) { sendError(res, "Invalid anomaly update."); return; }
  try { const [item] = await withUserContext(req.auth!.id, (tx) => tx.update(anomalies).set({ status: body.data.status, userFeedback: body.data.userFeedback ?? null }).where(and(eq(anomalies.id, id.data), eq(anomalies.userId, req.auth!.id))).returning()); if (!item) { sendError(res, "Anomaly not found.", 404); return; } res.json({ success: true, data: item }); }
  catch (error) { console.error(error); sendError(res, "Unable to update anomaly.", 500); }
}

/** Multi-rule anomaly scan: MAD robust z-score, duplicate charge, new merchant, subscription price hike, with weekly throttle. */
export async function detectSpendingAnomalies(req: Request, res: Response): Promise<void> {
  try {
    const result = await withUserContext(req.auth!.id, async (tx) => {
      const now = new Date();
      const since = new Date(now); since.setUTCDate(since.getUTCDate() - 180);
      const sevenDaysAgo = new Date(now); sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 7);

      const rows = await tx
        .select({
          id: transactions.id,
          categoryId: transactions.categoryId,
          amountMinor: transactions.amountMinor,
          occurredAt: transactions.occurredAt,
          merchantName: transactions.merchantName,
          rawDescription: transactions.rawDescription,
          currency: transactions.currency,
        })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.direction, "debit"), eq(transactions.isTransfer, false), gte(transactions.occurredAt, since), isNull(transactions.deletedAt)));

      const existingAnomalies = await tx
        .select({ transactionId: anomalies.transactionId, status: anomalies.status, createdAt: anomalies.createdAt, explanation: anomalies.explanation })
        .from(anomalies)
        .where(eq(anomalies.userId, req.auth!.id));

      const knownIds = new Set(existingAnomalies.map((x) => x.transactionId).filter((x): x is string => Boolean(x)));
      const recentAlertsCount7d = existingAnomalies.filter((x) => x.createdAt >= sevenDaysAgo).length;

      // Feedback-driven relaxation (AI-4.5): categories/merchants marked "dismissed" get relaxed spike threshold
      const rowById = new Map(rows.map((r) => [r.id, r]));
      const dismissedCategories = new Set<string>();
      const dismissedMerchants = new Set<string>();
      for (const a of existingAnomalies) {
        if (a.status !== "dismissed") continue;
        const linked = a.transactionId ? rowById.get(a.transactionId) : undefined;
        if (linked?.categoryId) dismissedCategories.add(linked.categoryId);
        const mName = typeof a.explanation?.merchant === "string" ? a.explanation.merchant.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() : "";
        if (mName) dismissedMerchants.add(mName);
      }

      const recurring = await tx
        .select({ merchantName: recurringSeries.merchantName, avgAmountMinor: recurringSeries.avgAmountMinor, kind: recurringSeries.kind, status: recurringSeries.status })
        .from(recurringSeries)
        .where(eq(recurringSeries.userId, req.auth!.id));

      const candidates = detectAnomalyCandidates({
        transactions: rows,
        existingAnomalyTxnIds: knownIds,
        dismissedCategories,
        dismissedMerchants,
        recurringSeries: recurring,
        recentAlertsCount7d,
        maxWeeklyAlerts: 5,
      });

      for (const c of candidates) {
        await tx.insert(anomalies).values({
          userId: req.auth!.id,
          transactionId: c.transactionId,
          type: c.type,
          severity: c.severity,
          score: c.score,
          explanation: c.explanation,
          status: "open",
        });
        await tx.insert(notifications).values({
          userId: req.auth!.id,
          type: "anomaly_detected",
          title: c.type === "duplicate"
            ? "Possible duplicate charge"
            : c.type === "price_hike"
              ? "Subscription price hike detected"
              : c.type === "new_merchant"
                ? "High spend at new merchant"
                : "Unusual transaction detected",
          body: String(c.explanation.reason ?? "Unusual spending activity detected."),
          data: { transactionId: c.transactionId, type: c.type, severity: c.severity },
        });
      }

      return { scannedTransactions: rows.length, created: candidates.length, typesDetected: candidates.map((c) => c.type) };
    });
    res.json({ success: true, message: "Spending anomaly scan completed.", data: result });
  } catch (error) { console.error("Anomaly detection:", error); sendError(res, "Unable to detect spending anomalies.", 500); }
}

export async function generateInsights(req: Request, res: Response): Promise<void> {
  try {
    const result = await withUserContext(req.auth!.id, async (tx) => {
      const now = new Date();
      const currentStart = new Date(now); currentStart.setUTCDate(currentStart.getUTCDate() - 30);
      const previousStart = new Date(now); previousStart.setUTCDate(previousStart.getUTCDate() - 60);
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";
      const rows = await tx
        .select({ amountMinor: transactions.amountMinor, direction: transactions.direction, occurredAt: transactions.occurredAt, categoryId: transactions.categoryId })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), eq(transactions.isTransfer, false), gte(transactions.occurredAt, previousStart), isNull(transactions.deletedAt)));

      const currentRows = rows.filter((x) => x.direction === "debit" && x.occurredAt >= currentStart);
      const previousRows = rows.filter((x) => x.direction === "debit" && x.occurredAt < currentStart);
      const current = currentRows.reduce((sum, x) => sum + x.amountMinor, 0n);
      const previous = previousRows.reduce((sum, x) => sum + x.amountMinor, 0n);
      const generated: Array<{ kind: string; title: string }> = [];
      const periodStart = currentStart.toISOString().slice(0, 10);
      const periodEnd = now.toISOString().slice(0, 10);

      const upsertInsight = async (item: { kind: string; title: string; body: string; data: Record<string, unknown>; impactMinor: bigint; rankScore: number; notify?: boolean }) => {
        const [existing] = await tx.select({ id: insights.id }).from(insights).where(and(eq(insights.userId, req.auth!.id), eq(insights.kind, item.kind), eq(insights.periodStart, periodStart))).limit(1);
        if (existing) return;
        await tx.insert(insights).values({ userId: req.auth!.id, kind: item.kind, title: item.title, body: item.body, data: item.data, impactMinor: item.impactMinor, rankScore: item.rankScore, periodStart, periodEnd });
        if (item.notify) {
          await tx.insert(notifications).values({ userId: req.auth!.id, type: "insight_generated", title: item.title, body: item.body, data: { insightKind: item.kind, periodStart } });
        }
        generated.push({ kind: item.kind, title: item.title });
      };

      // 1. Spending spike (AI-5.2)
      if (previous > 0n && current > previous * 120n / 100n && current - previous >= 50_000n) {
        const increasePercent = Number(((current - previous) * 10000n) / previous) / 100;
        await upsertInsight({
          kind: "spending_increase",
          title: "Your spending has increased",
          body: `Your debit transactions are ${increasePercent.toFixed(1)}% higher than the previous 30-day period.`,
          data: { currency, current30DayExpenseMinor: current.toString(), previous30DayExpenseMinor: previous.toString(), increasePercent },
          impactMinor: current - previous,
          rankScore: Math.min(1, increasePercent / 100),
          notify: true,
        });
      }

      // 2. Category trend surge (AI-5.2)
      const catCur = new Map<string, bigint>();
      const catPrev = new Map<string, bigint>();
      for (const r of currentRows) if (r.categoryId) catCur.set(r.categoryId, (catCur.get(r.categoryId) ?? 0n) + r.amountMinor);
      for (const r of previousRows) if (r.categoryId) catPrev.set(r.categoryId, (catPrev.get(r.categoryId) ?? 0n) + r.amountMinor);
      let topSurge: { categoryId: string; delta: bigint; pct: number } | null = null;
      for (const [cid, curVal] of catCur) {
        const prevVal = catPrev.get(cid) ?? 0n;
        if (prevVal > 0n && curVal > prevVal * 125n / 100n && curVal - prevVal >= 25_000n) {
          const delta = curVal - prevVal;
          const pct = Number((delta * 10000n) / prevVal) / 100;
          if (!topSurge || delta > topSurge.delta) topSurge = { categoryId: cid, delta, pct };
        }
      }
      if (topSurge) {
        const [cat] = await tx.select({ name: categories.name }).from(categories).where(eq(categories.id, topSurge.categoryId)).limit(1);
        await upsertInsight({
          kind: "category_trend",
          title: `${cat?.name ?? "Category"} spending surged`,
          body: `Spending in ${cat?.name ?? "this category"} rose by ${topSurge.pct.toFixed(1)}% over the last 30 days.`,
          data: { currency, categoryId: topSurge.categoryId, categoryName: cat?.name ?? null, deltaMinor: topSurge.delta.toString(), increasePercent: topSurge.pct },
          impactMinor: topSurge.delta,
          rankScore: Math.min(1, 0.5 + topSurge.pct / 200),
        });
      }

      // 3. Subscription cleanup (AI-5.2)
      const subs = await tx.select({ id: recurringSeries.id, avgAmountMinor: recurringSeries.avgAmountMinor, merchantName: recurringSeries.merchantName }).from(recurringSeries).where(and(eq(recurringSeries.userId, req.auth!.id), eq(recurringSeries.kind, "subscription"), eq(recurringSeries.status, "confirmed")));
      if (subs.length > 0) {
        const monthlySubTotal = subs.reduce((s, x) => s + x.avgAmountMinor, 0n);
        await upsertInsight({
          kind: "subscription_cleanup",
          title: "Review active subscriptions",
          body: `You have ${subs.length} confirmed subscription(s) totaling ${(Number(monthlySubTotal) / 100).toFixed(2)} ${currency}/cycle.`,
          data: { currency, count: subs.length, totalMinor: monthlySubTotal.toString() },
          impactMinor: monthlySubTotal,
          rankScore: 0.65,
        });
      }

      // 4. Goal progress (AI-5.2)
      const activeGoals = await tx.select({ id: goals.id, name: goals.name, targetMinor: goals.targetMinor, savedMinor: goals.savedMinor }).from(goals).where(and(eq(goals.userId, req.auth!.id), eq(goals.status, "active")));
      if (activeGoals.length > 0) {
        const nearest = activeGoals.sort((a, b) => Number(a.targetMinor - a.savedMinor - (b.targetMinor - b.savedMinor)))[0]!;
        const pct = Number((nearest.savedMinor * 10000n) / nearest.targetMinor) / 100;
        await upsertInsight({
          kind: "goal_progress",
          title: `Goal update: ${nearest.name}`,
          body: `You are ${pct.toFixed(1)}% of the way toward ${nearest.name}.`,
          data: { currency, goalId: nearest.id, progressPercent: pct, remainingMinor: (nearest.targetMinor - nearest.savedMinor).toString() },
          impactMinor: nearest.targetMinor - nearest.savedMinor,
          rankScore: 0.6,
        });
      }

      // 5. Savings opportunity (AI-5.2)
      const income30 = rows.filter((x) => x.direction === "credit" && x.occurredAt >= currentStart).reduce((sum, x) => sum + x.amountMinor, 0n);
      if (income30 > current && income30 - current >= 50_000n) {
        const surplus = income30 - current;
        await upsertInsight({
          kind: "savings_opportunity",
          title: "Monthly savings surplus available",
          body: `You saved ${(Number(surplus) / 100).toFixed(2)} ${currency} over the last 30 days. Consider allocating part of it toward your savings goals.`,
          data: { currency, surplusMinor: surplus.toString() },
          impactMinor: surplus,
          rankScore: 0.7,
        });
      }

      return { generatedCount: generated.length, generated, current30DayExpenseMinor: current.toString(), previous30DayExpenseMinor: previous.toString() };
    });
    res.json({ success: true, message: "Insight generation completed.", data: result });
  } catch (error) { console.error("Generate insights:", error); sendError(res, "Unable to generate insights.", 500); }
}

export async function getNetWorthSummary(req: Request, res: Response): Promise<void> {
  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [profile] = await tx.select({ currency: userProfiles.currency }).from(userProfiles).where(eq(userProfiles.userId, req.auth!.id)).limit(1);
      const currency = profile?.currency ?? "INR";

      const userAccounts = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.userId, req.auth!.id), eq(accounts.currency, currency), isNull(accounts.archivedAt)));
      const allTxns = await tx
        .select({
          accountId: transactions.accountId,
          categoryId: transactions.categoryId,
          merchantName: transactions.merchantName,
          rawDescription: transactions.rawDescription,
          amountMinor: transactions.amountMinor,
          direction: transactions.direction,
          isTransfer: transactions.isTransfer,
          occurredAt: transactions.occurredAt,
        })
        .from(transactions)
        .where(and(eq(transactions.userId, req.auth!.id), eq(transactions.currency, currency), isNull(transactions.deletedAt)));

      const userCategories = await tx
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .where(or(eq(categories.userId, req.auth!.id), isNull(categories.userId)));
      const investmentCategoryIds = new Set(
        userCategories
          .filter((c) => /invest|mutual|sip|stock|equity|ppf|epf|nps|gold/i.test(c.name) && !/transfer/i.test(c.name))
          .map((c) => c.id),
      );

      const ledgerInvMap = new Map<string, { name: string; totalMinor: bigint; count: number; lastDate: string }>();
      let ledgerInvestedTotalMinor = 0n;
      for (const t of allTxns) {
        if (t.direction !== "debit" || t.isTransfer || t.amountMinor <= 0n) continue;
        if (!t.categoryId || !investmentCategoryIds.has(t.categoryId)) continue;
        ledgerInvestedTotalMinor += t.amountMinor;
        const label = (t.merchantName || t.rawDescription).trim();
        const key = label.toLowerCase().replace(/\s+/g, " ").slice(0, 80);
        const dateIso = t.occurredAt.toISOString().slice(0, 10);
        const prev = ledgerInvMap.get(key);
        if (prev) {
          prev.totalMinor += t.amountMinor;
          prev.count += 1;
          if (dateIso > prev.lastDate) prev.lastDate = dateIso;
        } else {
          ledgerInvMap.set(key, { name: label, totalMinor: t.amountMinor, count: 1, lastDate: dateIso });
        }
      }

      let liquidAndAccountAssetsMinor = 0n;
      let accountLiabilitiesMinor = 0n;
      const accountBreakdown = userAccounts.map((acc) => {
        let bal = acc.openingBalanceMinor;
        for (const t of allTxns) {
          if (t.accountId !== acc.id) continue;
          if (acc.isLiability) bal += t.direction === "debit" ? t.amountMinor : -t.amountMinor;
          else bal += t.direction === "credit" ? t.amountMinor : -t.amountMinor;
        }
        if (acc.includeInNetWorth) {
          if (acc.isLiability) accountLiabilitiesMinor += bal > 0n ? bal : 0n;
          else liquidAndAccountAssetsMinor += bal;
        }
        return {
          id: acc.id,
          name: acc.name,
          type: acc.type,
          isLiability: acc.isLiability,
          includeInNetWorth: acc.includeInNetWorth,
          balanceMinor: bal.toString(),
        };
      });

      const userAssets = await tx
        .select()
        .from(assets)
        .where(and(eq(assets.userId, req.auth!.id), eq(assets.currency, currency), isNull(assets.archivedAt)));
      const manualAssetsMinor = userAssets.reduce((s, a) => s + a.currentValueMinor, 0n);

      const userLoans = await tx.select().from(loans).where(eq(loans.userId, req.auth!.id));
      const loansMinor = userLoans.reduce((s, l) => s + l.principalMinor, 0n);

      const totalAssetsMinor = liquidAndAccountAssetsMinor + manualAssetsMinor;
      const totalLiabilitiesMinor = accountLiabilitiesMinor + loansMinor;
      const netWorthMinor = totalAssetsMinor - totalLiabilitiesMinor;

      const curMonth = monthStart(new Date());
      const [existingSnap] = await tx
        .select({ id: netWorthSnapshots.id })
        .from(netWorthSnapshots)
        .where(and(eq(netWorthSnapshots.userId, req.auth!.id), eq(netWorthSnapshots.month, curMonth)))
        .limit(1);
      if (existingSnap) {
        await tx.update(netWorthSnapshots).set({ assetsMinor: totalAssetsMinor, liabilitiesMinor: totalLiabilitiesMinor }).where(eq(netWorthSnapshots.id, existingSnap.id));
      } else {
        await tx.insert(netWorthSnapshots).values({ userId: req.auth!.id, month: curMonth, assetsMinor: totalAssetsMinor, liabilitiesMinor: totalLiabilitiesMinor, breakdown: { manualAssetsMinor: manualAssetsMinor.toString(), loansMinor: loansMinor.toString() } });
      }

      const snapshots = await tx
        .select()
        .from(netWorthSnapshots)
        .where(eq(netWorthSnapshots.userId, req.auth!.id))
        .orderBy(asc(netWorthSnapshots.month))
        .limit(24);

      const allocationByType = new Map<string, bigint>();
      if (liquidAndAccountAssetsMinor > 0n) allocationByType.set("cash_and_bank", liquidAndAccountAssetsMinor);
      for (const a of userAssets) {
        allocationByType.set(a.type, (allocationByType.get(a.type) ?? 0n) + a.currentValueMinor);
      }

      return {
        currency,
        netWorthMinor: netWorthMinor.toString(),
        totalAssetsMinor: totalAssetsMinor.toString(),
        totalLiabilitiesMinor: totalLiabilitiesMinor.toString(),
        accountBreakdown,
        assets: userAssets.map((a) => ({ ...a, currentValueMinor: a.currentValueMinor.toString() })),
        ledgerInvestments: {
          totalMinor: ledgerInvestedTotalMinor.toString(),
          count: ledgerInvMap.size,
          items: [...ledgerInvMap.entries()]
            .map(([key, v]) => ({ key, name: v.name, totalMinor: v.totalMinor.toString(), count: v.count, lastDate: v.lastDate }))
            .sort((a, b) => Number(BigInt(b.totalMinor) - BigInt(a.totalMinor))),
        },
        loans: userLoans.map((l) => ({ ...l, principalMinor: l.principalMinor.toString(), emiMinor: l.emiMinor.toString() })),
        allocation: [...allocationByType.entries()].map(([type, valueMinor]) => ({ type, valueMinor: valueMinor.toString() })),
        snapshots: snapshots.map((s) => ({
          month: s.month,
          assetsMinor: s.assetsMinor.toString(),
          liabilitiesMinor: s.liabilitiesMinor.toString(),
          netWorthMinor: (s.assetsMinor - s.liabilitiesMinor).toString(),
        })),
      };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Net worth error:", error); sendError(res, "Unable to calculate net worth.", 500); }
}

export async function globalSearch(req: Request, res: Response): Promise<void> {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
  if (!q) { res.json({ success: true, data: { transactions: [], goals: [], accounts: [], assets: [] } }); return; }
  const pattern = `%${q}%`;
  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      const [txns, goalRows, acctRows, assetRows] = await Promise.all([
        tx.select({ id: transactions.id, merchantName: transactions.merchantName, rawDescription: transactions.rawDescription, amountMinor: transactions.amountMinor, direction: transactions.direction, occurredAt: transactions.occurredAt, currency: transactions.currency })
          .from(transactions)
          .where(and(eq(transactions.userId, req.auth!.id), isNull(transactions.deletedAt), or(ilike(transactions.merchantName, pattern), ilike(transactions.rawDescription, pattern))))
          .orderBy(desc(transactions.occurredAt))
          .limit(8),
        tx.select({ id: goals.id, name: goals.name, targetMinor: goals.targetMinor, savedMinor: goals.savedMinor, status: goals.status })
          .from(goals)
          .where(and(eq(goals.userId, req.auth!.id), ilike(goals.name, pattern)))
          .limit(5),
        tx.select({ id: accounts.id, name: accounts.name, type: accounts.type, institution: accounts.institution })
          .from(accounts)
          .where(and(eq(accounts.userId, req.auth!.id), isNull(accounts.archivedAt), ilike(accounts.name, pattern)))
          .limit(5),
        tx.select({ id: assets.id, name: assets.name, type: assets.type, currentValueMinor: assets.currentValueMinor })
          .from(assets)
          .where(and(eq(assets.userId, req.auth!.id), isNull(assets.archivedAt), ilike(assets.name, pattern)))
          .limit(5),
      ]);

      return {
        transactions: txns.map((t) => ({ ...t, amountMinor: t.amountMinor.toString(), occurredAt: t.occurredAt.toISOString() })),
        goals: goalRows.map((g) => ({ ...g, targetMinor: g.targetMinor.toString(), savedMinor: g.savedMinor.toString() })),
        accounts: acctRows,
        assets: assetRows.map((a) => ({ ...a, currentValueMinor: a.currentValueMinor.toString() })),
      };
    });
    res.json({ success: true, data });
  } catch (error) { console.error("Global search error:", error); sendError(res, "Unable to perform search.", 500); }
}
