
import type { Request, Response } from "express";

import {
  and,
  asc,
  eq,
  gte,
  inArray,
  lt,
  isNull,
  notExists,
  or,
  sql,
} from "drizzle-orm";

import { withUserContext } from "../../db/with-user-context.js";

import {
  budgets,
  categories,
  transactions,
  transactionSplits,
  notifications,
  recurringSeries,
  userProfiles,
} from "../../db/schema/index.js";

import {
  createBudgetSchema,
  updateBudgetSchema,
  budgetIdSchema,
  budgetListQuerySchema,
  suggestBudgetsSchema,
  copyPreviousBudgetsSchema,
} from "./budgets.validation.js";

import {
  getPreviousPeriodStart,
  calculateBudgetAmounts,
  calculateBudgetPaceAndProjection,
  suggestBudgetLimitMinor,
} from "./budget-calculations.js";

type DbTransaction = Parameters<
  Parameters<typeof import("../../db/index.js").db.transaction>[0]
>[0];

// ---------------------------------------------
// VALIDATION ERROR
// ---------------------------------------------

function sendValidationError(
  error: {
    issues: Array<{
      message: string;
      path: PropertyKey[];
    }>;
  },
  res: Response,
): void {
  res.status(400).json({
    success: false,
    message: "Invalid request data.",
    errors: error.issues.map((issue) => ({
      field: issue.path.join("."),
      message: issue.message,
    })),
  });
}

// ---------------------------------------------
// SERIALIZER
// ---------------------------------------------

function serializeBudget(budget: typeof budgets.$inferSelect) {
  return {
    ...budget,
    limitMinor: budget.limitMinor.toString(),
  };
}

// ---------------------------------------------
// ID VALIDATION
// ---------------------------------------------

function getBudgetId(req: Request, res: Response): string | null {
  const parsed = budgetIdSchema.safeParse(req.params.id);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid budget ID.",
    });

    return null;
  }

  return parsed.data;
}

// ---------------------------------------------
// DATE HELPERS
// ---------------------------------------------

function getPeriodRange(period: string, startDate: string) {
  const start = new Date(`${startDate}T00:00:00.000Z`);

  const end = new Date(start);

  if (period === "weekly") {
    end.setUTCDate(end.getUTCDate() + 7);
  } else if (period === "monthly") {
    end.setUTCMonth(end.getUTCMonth() + 1);
  } else {
    end.setUTCFullYear(end.getUTCFullYear() + 1);
  }

  return { start, end };
}

function isValidPeriodStart(period: string, date: string): boolean {
  const value = new Date(`${date}T00:00:00.000Z`);

  if (period === "weekly") {
    return value.getUTCDay() === 1;
  }

  if (period === "monthly") {
    return value.getUTCDate() === 1;
  }

  return value.getUTCMonth() === 0 && value.getUTCDate() === 1;
}

function validatePeriodStart(
  period: string,
  date: string,
): boolean {
  return isValidPeriodStart(period, date);
}

// Spending is calculated in the user's primary currency. Split allocations are
// counted instead of their parent transaction to avoid double counting.
async function getBudgetSpentMinor(
  tx: DbTransaction,
  userId: string,
  categoryId: string | null,
  range: { start: Date; end: Date },
  currency: string,
): Promise<bigint> {
  const conditions = [
    eq(transactions.userId, userId),
    eq(transactions.currency, currency),
    eq(transactions.direction, "debit"),
    eq(transactions.isTransfer, false),
    isNull(transactions.deletedAt),
    gte(transactions.occurredAt, range.start),
    lt(transactions.occurredAt, range.end),
  ];
  const normalConditions = [...conditions];
  let matchedCategoryIds: string[] | null = null;
  if (categoryId) {
    const [targetCat] = await tx
      .select({ name: categories.name, kind: categories.kind })
      .from(categories)
      .where(eq(categories.id, categoryId))
      .limit(1);
    if (targetCat) {
      const siblingCats = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(
            eq(categories.kind, targetCat.kind),
            sql`lower(${categories.name}) = ${targetCat.name.trim().toLowerCase()}`,
          ),
        );
      matchedCategoryIds = siblingCats.length > 0 ? siblingCats.map((c) => c.id) : [categoryId];
    } else {
      matchedCategoryIds = [categoryId];
    }
  }

  if (matchedCategoryIds) normalConditions.push(inArray(transactions.categoryId, matchedCategoryIds));

  const [normal] = await tx.select({
    total: sql<string>`COALESCE(SUM(${transactions.amountMinor}), 0)::text`,
  }).from(transactions).where(and(
    ...normalConditions,
    notExists(tx.select({ id: transactionSplits.id }).from(transactionSplits).where(
      eq(transactionSplits.transactionId, transactions.id),
    )),
  ));

  const splitConditions = [...conditions];
  if (matchedCategoryIds) splitConditions.push(inArray(transactionSplits.categoryId, matchedCategoryIds));
  const [split] = await tx.select({
    total: sql<string>`COALESCE(SUM(${transactionSplits.amountMinor}), 0)::text`,
  }).from(transactionSplits).innerJoin(
    transactions, eq(transactionSplits.transactionId, transactions.id),
  ).where(and(...splitConditions));

  return BigInt(normal?.total ?? "0") + BigInt(split?.total ?? "0");
}

// ---------------------------------------------
// CATEGORY VALIDATION
// ---------------------------------------------

async function validateExpenseCategory(
  tx: DbTransaction,
  categoryId: string | null | undefined,
  userId?: string,
) {
  if (categoryId === undefined || categoryId === null) {
    return true;
  }

  const [category] = await tx
    .select()
    .from(categories)
    .where(
      userId
        ? and(
            eq(categories.id, categoryId),
            or(isNull(categories.userId), eq(categories.userId, userId)),
          )
        : eq(categories.id, categoryId),
    )
    .limit(1);

  return category?.kind === "expense";
}

// ---------------------------------------------
// CREATE BUDGET
// POST /api/budgets
// ---------------------------------------------

export async function createBudget(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = createBudgetSchema.safeParse(req.body);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    if (!validatePeriodStart(input.period, input.month)) {
      res.status(400).json({
        success: false,
        message:
          "Invalid period start date. Weekly budgets must start on Monday, monthly budgets on the first day of the month, and yearly budgets on January 1.",
      });
      return;
    }

    const result = await withUserContext(userId, async (tx) => {
      const validCategory = await validateExpenseCategory(
        tx,
        input.categoryId,
        userId,
      );

      if (!validCategory) {
        return { error: "INVALID_CATEGORY" as const };
      }

      const [created] = await tx
        .insert(budgets)
        .values({
          userId,
          categoryId: input.categoryId ?? null,
          period: input.period,
          month: input.month,
          limitMinor: BigInt(input.limitMinor),
          rollover: input.rollover ?? false,
          alertThresholds: input.alertThresholds ?? [50, 80, 100],
        })
        .returning();

      return { data: created };
    });

    if ("error" in result) {
      res.status(400).json({
        success: false,
        message: "Category must be an accessible expense category.",
      });
      return;
    }

    if (!result.data) {
      res.status(500).json({
        success: false,
        message: "Budget creation failed.",
      });
      return;
    }

    res.status(201).json({
      success: true,
      message: "Budget created successfully.",
      data: serializeBudget(result.data),
    });
  } catch (error) {
    console.error("Create budget error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to create budget. Check whether a budget already exists for this category and period.",
    });
  }
}

// ---------------------------------------------
// GET ALL BUDGETS
// GET /api/budgets
// ---------------------------------------------

export async function getBudgets(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = budgetListQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const query = parsed.data;

    const result = await withUserContext(userId, async (tx) => {
      const conditions = [eq(budgets.userId, userId)];

      if (query.period) {
        conditions.push(eq(budgets.period, query.period));
      }

      if (query.month) {
        conditions.push(eq(budgets.month, query.month));
      }

      if (query.categoryId) {
        conditions.push(eq(budgets.categoryId, query.categoryId));
      }

      return tx
        .select()
        .from(budgets)
        .where(and(...conditions))
        .orderBy(asc(budgets.month));
    });

    res.status(200).json({
      success: true,
      message: "Budgets fetched successfully.",
      count: result.length,
      data: result.map(serializeBudget),
    });
  } catch (error) {
    console.error("Get budgets error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to fetch budgets.",
    });
  }
}

// ---------------------------------------------
// GET BUDGET BY ID
// GET /api/budgets/:id
// ---------------------------------------------

export async function getBudgetById(
  req: Request,
  res: Response,
): Promise<void> {
  const budgetId = getBudgetId(req, res);

  if (!budgetId) return;

  try {
    const userId = req.auth!.id;

    const budget = await withUserContext(userId, async (tx) => {
      const [result] = await tx
        .select()
        .from(budgets)
        .where(
          and(
            eq(budgets.id, budgetId),
            eq(budgets.userId, userId),
          ),
        )
        .limit(1);

      return result;
    });

    if (!budget) {
      res.status(404).json({
        success: false,
        message: "Budget not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Budget fetched successfully.",
      data: serializeBudget(budget),
    });
  } catch (error) {
    console.error("Get budget error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to fetch budget.",
    });
  }
}

// ---------------------------------------------
// UPDATE BUDGET
// PATCH /api/budgets/:id
// ---------------------------------------------

export async function updateBudget(
  req: Request,
  res: Response,
): Promise<void> {
  const budgetId = getBudgetId(req, res);

  if (!budgetId) return;

  const parsed = updateBudgetSchema.safeParse(req.body);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const result = await withUserContext(userId, async (tx) => {
      const [existing] = await tx
        .select()
        .from(budgets)
        .where(
          and(
            eq(budgets.id, budgetId),
            eq(budgets.userId, userId),
          ),
        )
        .limit(1);

      if (!existing) {
        return { error: "NOT_FOUND" as const };
      }

      const nextPeriod = input.period ?? existing.period;
      const nextMonth = input.month ?? existing.month;

      if (!validatePeriodStart(nextPeriod, nextMonth)) {
        return { error: "INVALID_PERIOD_DATE" as const };
      }

      const nextCategory =
        input.categoryId !== undefined
          ? input.categoryId
          : existing.categoryId;

      const validCategory = await validateExpenseCategory(
        tx,
        nextCategory,
      );

      if (!validCategory) {
        return { error: "INVALID_CATEGORY" as const };
      }

      const updates = {
        ...(input.categoryId !== undefined && {
          categoryId: input.categoryId,
        }),
        ...(input.period !== undefined && {
          period: input.period,
        }),
        ...(input.month !== undefined && {
          month: input.month,
        }),
        ...(input.limitMinor !== undefined && {
          limitMinor: BigInt(input.limitMinor),
        }),
        ...(input.rollover !== undefined && {
          rollover: input.rollover,
        }),
        ...(input.alertThresholds !== undefined && {
          alertThresholds: input.alertThresholds,
        }),
      };

      const [updated] = await tx
        .update(budgets)
        .set(updates)
        .where(
          and(
            eq(budgets.id, budgetId),
            eq(budgets.userId, userId),
          ),
        )
        .returning();

      return { data: updated };
    });

    if ("error" in result) {
      const errors = {
        NOT_FOUND: {
          status: 404,
          message: "Budget not found.",
        },
        INVALID_CATEGORY: {
          status: 400,
          message: "Category must be an accessible expense category.",
        },
        INVALID_PERIOD_DATE: {
          status: 400,
          message: "Invalid period start date.",
        },
      } as const;

      const response = errors[result.error as keyof typeof errors];

      res.status(response.status).json({
        success: false,
        message: response.message,
      });
      return;
    }

    if (!result.data) {
      res.status(500).json({
        success: false,
        message: "Budget update failed.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Budget updated successfully.",
      data: serializeBudget(result.data),
    });
  } catch (error) {
    console.error("Update budget error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to update budget.",
    });
  }
}

// ---------------------------------------------
// DELETE BUDGET
// DELETE /api/budgets/:id
// ---------------------------------------------

export async function deleteBudget(
  req: Request,
  res: Response,
): Promise<void> {
  const budgetId = getBudgetId(req, res);

  if (!budgetId) return;

  try {
    const userId = req.auth!.id;

    const [deleted] = await withUserContext(userId, async (tx) => {
      return tx
        .delete(budgets)
        .where(
          and(
            eq(budgets.id, budgetId),
            eq(budgets.userId, userId),
          ),
        )
        .returning();
    });

    if (!deleted) {
      res.status(404).json({
        success: false,
        message: "Budget not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Budget deleted successfully.",
      data: serializeBudget(deleted),
    });
  } catch (error) {
    console.error("Delete budget error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to delete budget.",
    });
  }
}


// ---------------------------------------------
// GET BUDGET HISTORY
// GET /api/budgets/history
// Returns budgets whose configured period has ended.
// ---------------------------------------------

export async function getBudgetHistory(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = budgetListQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const now = new Date();
    const result = await withUserContext(userId, async (tx) => {
      const conditions = [eq(budgets.userId, userId)];
      if (parsed.data.period) conditions.push(eq(budgets.period, parsed.data.period));
      if (parsed.data.month) conditions.push(eq(budgets.month, parsed.data.month));
      if (parsed.data.categoryId) conditions.push(eq(budgets.categoryId, parsed.data.categoryId));
      const rows = await tx.select().from(budgets).where(and(...conditions)).orderBy(asc(budgets.month));
      return rows.filter((budget) => getPeriodRange(budget.period, budget.month).end <= now);
    });

    res.status(200).json({
      success: true,
      message: "Budget history fetched successfully.",
      count: result.length,
      data: result.map(serializeBudget),
    });
  } catch (error) {
    console.error("Get budget history error:", error);
    res.status(500).json({ success: false, message: "Unable to fetch budget history." });
  }
}

// ---------------------------------------------
// GET BUDGET PROGRESS
// GET /api/budgets/:id/progress
// ---------------------------------------------


async function checkAndEmitBudgetThresholds(
  tx: DbTransaction,
  userId: string,
  budget: typeof budgets.$inferSelect,
  percentageUsed: number,
): Promise<number[]> {
  const triggeredThresholds = budget.alertThresholds.filter(
    (threshold) => percentageUsed >= threshold,
  );

  if (triggeredThresholds.length > 0) {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${budget.id}, 0))`);

    const existingNotifications = await tx
      .select({ data: notifications.data })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          eq(notifications.type, "budget_threshold"),
        ),
      );

    for (const threshold of triggeredThresholds) {
      const alreadySent = existingNotifications.some(
        (item) => item.data?.budgetId === budget.id && item.data?.threshold === threshold,
      );
      if (!alreadySent) {
        await tx.insert(notifications).values({
          userId,
          type: "budget_threshold",
          title: `Budget ${threshold}% reached`,
          body: `You have used ${percentageUsed.toFixed(1)}% of this budget.`,
          data: { budgetId: budget.id, threshold, percentageUsed },
        });
      }
    }
  }

  return triggeredThresholds;
}

/**
 * Evaluates all user budgets whose period covers any of `dates` (e.g. after
 * committing a mid-month bank statement upload) and triggers threshold alerts.
 */
export async function syncBudgetAlertsForDates(
  tx: DbTransaction,
  userId: string,
  dates: Date[],
): Promise<void> {
  if (!dates.length) return;

  const userBudgets = await tx
    .select()
    .from(budgets)
    .where(eq(budgets.userId, userId));

  if (!userBudgets.length) return;

  const [profile] = await tx
    .select({ currency: userProfiles.currency })
    .from(userProfiles)
    .where(eq(userProfiles.userId, userId))
    .limit(1);
  const currency = profile?.currency ?? "INR";

  for (const budget of userBudgets) {
    const range = getPeriodRange(budget.period, budget.month);
    const touchesBudgetPeriod = dates.some(
      (dt) => dt >= range.start && dt < range.end,
    );
    if (!touchesBudgetPeriod) continue;

    const spentMinor = await getBudgetSpentMinor(
      tx,
      userId,
      budget.categoryId,
      range,
      currency,
    );

    let rolloverMinor = 0n;
    if (budget.rollover) {
      const previousStart = getPreviousPeriodStart(budget.period, budget.month);
      const [previousBudget] = await tx
        .select()
        .from(budgets)
        .where(
          and(
            eq(budgets.userId, userId),
            eq(budgets.period, budget.period),
            eq(budgets.month, previousStart),
            budget.categoryId === null
              ? isNull(budgets.categoryId)
              : eq(budgets.categoryId, budget.categoryId),
          ),
        )
        .limit(1);
      if (previousBudget) {
        const previousRange = getPeriodRange(previousBudget.period, previousBudget.month);
        const previousSpent = await getBudgetSpentMinor(
          tx,
          userId,
          previousBudget.categoryId,
          previousRange,
          currency,
        );
        rolloverMinor =
          previousBudget.limitMinor > previousSpent
            ? previousBudget.limitMinor - previousSpent
            : 0n;
      }
    }

    const { percentageUsed } = calculateBudgetAmounts(
      budget.limitMinor,
      spentMinor,
      rolloverMinor,
    );

    await checkAndEmitBudgetThresholds(tx, userId, budget, percentageUsed);
  }
}

export async function getBudgetProgress(
  req: Request,
  res: Response,
): Promise<void> {
  const budgetId = getBudgetId(req, res);

  if (!budgetId) return;

  try {
    const userId = req.auth!.id;

    const result = await withUserContext(userId, async (tx) => {
      const [budget] = await tx
        .select()
        .from(budgets)
        .where(
          and(
            eq(budgets.id, budgetId),
            eq(budgets.userId, userId),
          ),
        )
        .limit(1);

      if (!budget) return null;

      const range = getPeriodRange(
        budget.period,
        budget.month,
      );
      const [profile] = await tx
        .select({ currency: userProfiles.currency })
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId))
        .limit(1);
      const currency = profile?.currency ?? "INR";

      // A budget is evaluated in the user's configured primary currency.
      const spentMinor = await getBudgetSpentMinor(
        tx, userId, budget.categoryId, range, currency,
      );

      // Rollover carries only the previous period's unused allocation forward.
      // It is calculated from the previous budget record and never carries a
      // negative balance (overspending does not reduce the next period's limit).
      let rolloverMinor = 0n;
      if (budget.rollover) {
        const previousStart = getPreviousPeriodStart(budget.period, budget.month);
        const [previousBudget] = await tx.select().from(budgets).where(and(
          eq(budgets.userId, userId),
          eq(budgets.period, budget.period),
          eq(budgets.month, previousStart),
          budget.categoryId === null
            ? isNull(budgets.categoryId)
            : eq(budgets.categoryId, budget.categoryId),
        )).limit(1);

        if (previousBudget) {
          const previousRange = getPeriodRange(previousBudget.period, previousBudget.month);
          const previousSpent = await getBudgetSpentMinor(
            tx, userId, previousBudget.categoryId, previousRange, currency,
          );
          rolloverMinor = previousBudget.limitMinor > previousSpent
            ? previousBudget.limitMinor - previousSpent
            : 0n;
        }
      }

      const amounts = calculateBudgetAmounts(budget.limitMinor, spentMinor, rolloverMinor);
      const { effectiveLimitMinor, remainingMinor, exceededMinor, percentageUsed } = amounts;

      // Include upcoming confirmed/detected recurring items for end-of-period projection (PRD 11.8).
      const now = new Date();
      const todayIso = now.toISOString().slice(0, 10);
      const endIso = range.end.toISOString().slice(0, 10);
      const recurringRows = await tx
        .select({
          avgAmountMinor: recurringSeries.avgAmountMinor,
          nextExpected: recurringSeries.nextExpected,
          categoryId: recurringSeries.categoryId,
          kind: recurringSeries.kind,
          status: recurringSeries.status,
        })
        .from(recurringSeries)
        .where(eq(recurringSeries.userId, userId));

      let upcomingRecurringMinor = 0n;
      for (const item of recurringRows) {
        if (item.status === "dismissed" || item.status === "ended" || item.kind === "salary") continue;
        if (budget.categoryId && item.categoryId !== budget.categoryId) continue;
        if (item.nextExpected && item.nextExpected > todayIso && item.nextExpected < endIso) {
          upcomingRecurringMinor += item.avgAmountMinor;
        }
      }

      const pace = calculateBudgetPaceAndProjection({
        effectiveLimitMinor,
        spentMinor,
        periodStart: range.start,
        periodEnd: range.end,
        now,
        upcomingRecurringMinor,
      });

      const triggeredThresholds = await checkAndEmitBudgetThresholds(
        tx,
        userId,
        budget,
        percentageUsed,
      );

      return {
        budget,
        spentMinor,
        rolloverMinor,
        effectiveLimitMinor,
        remainingMinor,
        exceededMinor,
        percentageUsed,
        pace,
        triggeredThresholds,
        range,
        currency,
      };
    });

    if (!result) {
      res.status(404).json({
        success: false,
        message: "Budget not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Budget progress fetched successfully.",
      data: {
        budget: serializeBudget(result.budget),
        periodStart: result.range.start.toISOString(),
        periodEnd: result.range.end.toISOString(),
        limitMinor: result.budget.limitMinor.toString(),
        rolloverMinor: result.rolloverMinor.toString(),
        effectiveLimitMinor: result.effectiveLimitMinor.toString(),
        spentMinor: result.spentMinor.toString(),
        remainingMinor: result.remainingMinor.toString(),
        exceededMinor: result.exceededMinor.toString(),
        percentageUsed: result.percentageUsed,
        isExceeded: result.spentMinor > result.effectiveLimitMinor,
        idealTodayMinor: result.pace.idealTodayMinor.toString(),
        projectedMinor: result.pace.projectedMinor.toString(),
        isOverPace: result.pace.isOverPace,
        elapsedDays: result.pace.elapsedDays,
        totalDays: result.pace.totalDays,
        currency: result.currency,
        triggeredThresholds: result.triggeredThresholds,
      },
    });
  } catch (error) {
    console.error("Get budget progress error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to fetch budget progress.",
    });
  }
}

// ---------------------------------------------
// SUGGEST BUDGETS FROM HISTORY (PRD FR-4.4 / AI-5.4)
// POST /api/budgets/suggest
// ---------------------------------------------

export async function suggestBudgets(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = suggestBudgetsSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const now = new Date();
    const targetMonth = parsed.data.month ?? `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
    if (!validatePeriodStart("monthly", targetMonth)) {
      res.status(400).json({
        success: false,
        message: "Target month must be the first day of the month (YYYY-MM-01).",
      });
      return;
    }

    const lookback = parsed.data.lookbackMonths;
    const targetStart = new Date(`${targetMonth}T00:00:00.000Z`);
    const lookbackStart = new Date(targetStart);
    lookbackStart.setUTCMonth(lookbackStart.getUTCMonth() - lookback);

    const data = await withUserContext(userId, async (tx) => {
      const [profile] = await tx
        .select({ currency: userProfiles.currency, monthlyIncomeMinor: userProfiles.monthlyIncomeMinor })
        .from(userProfiles)
        .where(eq(userProfiles.userId, userId))
        .limit(1);
      const currency = profile?.currency ?? "INR";

      const expenseCategories = await tx
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .where(
          and(
            eq(categories.kind, "expense"),
            or(isNull(categories.userId), eq(categories.userId, userId)),
          ),
        );
      const categoryNameById = new Map(expenseCategories.map((c) => [c.id, c.name]));

      const txnRows = await tx
        .select({
          id: transactions.id,
          categoryId: transactions.categoryId,
          amountMinor: transactions.amountMinor,
          occurredAt: transactions.occurredAt,
        })
        .from(transactions)
        .where(and(
          eq(transactions.userId, userId),
          eq(transactions.currency, currency),
          eq(transactions.direction, "debit"),
          eq(transactions.isTransfer, false),
          isNull(transactions.deletedAt),
          gte(transactions.occurredAt, lookbackStart),
          lt(transactions.occurredAt, targetStart),
        ));

      const splitRows = await tx
        .select({
          transactionId: transactionSplits.transactionId,
          categoryId: transactionSplits.categoryId,
          amountMinor: transactionSplits.amountMinor,
          occurredAt: transactions.occurredAt,
        })
        .from(transactionSplits)
        .innerJoin(transactions, eq(transactionSplits.transactionId, transactions.id))
        .where(and(
          eq(transactions.userId, userId),
          eq(transactions.currency, currency),
          eq(transactions.direction, "debit"),
          eq(transactions.isTransfer, false),
          isNull(transactions.deletedAt),
          gte(transactions.occurredAt, lookbackStart),
          lt(transactions.occurredAt, targetStart),
        ));

      const splitParentIds = new Set(splitRows.map((s) => s.transactionId));
      const monthBuckets = new Map<string, Map<string, bigint>>();
      const monthsList: string[] = [];
      for (let i = lookback; i >= 1; i -= 1) {
        const d = new Date(targetStart);
        d.setUTCMonth(d.getUTCMonth() - i);
        monthsList.push(d.toISOString().slice(0, 7));
      }

      const addSpend = (categoryId: string | null, occurredAt: Date, amount: bigint) => {
        if (!categoryId || !categoryNameById.has(categoryId)) return;
        const ym = occurredAt.toISOString().slice(0, 7);
        const byMonth = monthBuckets.get(categoryId) ?? new Map<string, bigint>();
        byMonth.set(ym, (byMonth.get(ym) ?? 0n) + amount);
        monthBuckets.set(categoryId, byMonth);
      };

      for (const row of txnRows) {
        if (!splitParentIds.has(row.id)) addSpend(row.categoryId, row.occurredAt, row.amountMinor);
      }
      for (const split of splitRows) {
        addSpend(split.categoryId, split.occurredAt, split.amountMinor);
      }

      const existingBudgets = await tx
        .select()
        .from(budgets)
        .where(and(eq(budgets.userId, userId), eq(budgets.period, "monthly"), eq(budgets.month, targetMonth)));
      const existingByCat = new Map<string, typeof existingBudgets[number]>();
      for (const b of existingBudgets) {
        existingByCat.set(b.categoryId ?? "__overall__", b);
      }

      const suggestions = [...monthBuckets.entries()].map(([categoryId, byMonth]) => {
        const series = monthsList.map((ym) => byMonth.get(ym) ?? 0n);
        const suggestedLimitMinor = suggestBudgetLimitMinor(series);
        const existing = existingByCat.get(categoryId);
        return {
          categoryId,
          categoryName: categoryNameById.get(categoryId) ?? "Unknown",
          suggestedLimitMinor: suggestedLimitMinor.toString(),
          currentLimitMinor: existing ? existing.limitMinor.toString() : null,
          deltaMinor: existing ? (suggestedLimitMinor - existing.limitMinor).toString() : suggestedLimitMinor.toString(),
          monthlyHistoryMinor: series.map((v) => v.toString()),
        };
      }).filter((item) => BigInt(item.suggestedLimitMinor) > 0n);

      const suggestedTotal = suggestions.reduce((sum, item) => sum + BigInt(item.suggestedLimitMinor), 0n);
      const incomeMinor = profile?.monthlyIncomeMinor ?? null;
      const fiftyThirtyTwenty = incomeMinor && incomeMinor > 0n
        ? {
            needs50Minor: ((incomeMinor * 50n) / 100n).toString(),
            wants30Minor: ((incomeMinor * 30n) / 100n).toString(),
            savings20Minor: ((incomeMinor * 20n) / 100n).toString(),
          }
        : null;

      return {
        targetMonth,
        lookbackMonths: lookback,
        currency,
        suggestedOverallMinor: suggestedTotal.toString(),
        currentOverallMinor: existingByCat.get("__overall__")?.limitMinor.toString() ?? null,
        monthlyIncomeMinor: incomeMinor?.toString() ?? null,
        fiftyThirtyTwenty,
        suggestions,
      };
    });

    res.status(200).json({
      success: true,
      message: "Budget suggestions generated successfully.",
      data: data,
    });
  } catch (error) {
    console.error("Suggest budgets error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to generate budget suggestions.",
    });
  }
}

// ---------------------------------------------
// COPY PREVIOUS PERIOD BUDGETS (PRD S7)
// POST /api/budgets/copy-previous
// ---------------------------------------------

export async function copyPreviousBudgets(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = copyPreviousBudgetsSchema.safeParse(req.body);
  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  const { period, month } = parsed.data;
  if (!validatePeriodStart(period, month)) {
    res.status(400).json({
      success: false,
      message: "Invalid period start date.",
    });
    return;
  }

  try {
    const userId = req.auth!.id;
    const previousStart = getPreviousPeriodStart(period, month);

    const result = await withUserContext(userId, async (tx) => {
      const prevBudgets = await tx
        .select()
        .from(budgets)
        .where(and(eq(budgets.userId, userId), eq(budgets.period, period), eq(budgets.month, previousStart)));

      if (prevBudgets.length === 0) {
        return { copied: 0, skipped: 0, items: [] as Array<ReturnType<typeof serializeBudget>> };
      }

      const existing = await tx
        .select({ categoryId: budgets.categoryId })
        .from(budgets)
        .where(and(eq(budgets.userId, userId), eq(budgets.period, period), eq(budgets.month, month)));
      const existingCats = new Set(existing.map((e) => e.categoryId ?? "__overall__"));

      const toInsert = prevBudgets.filter((b) => !existingCats.has(b.categoryId ?? "__overall__"));
      if (toInsert.length === 0) {
        return { copied: 0, skipped: prevBudgets.length, items: [] as Array<ReturnType<typeof serializeBudget>> };
      }

      const inserted = await tx
        .insert(budgets)
        .values(
          toInsert.map((b) => ({
            userId,
            categoryId: b.categoryId,
            period,
            month,
            limitMinor: b.limitMinor,
            rollover: b.rollover,
            alertThresholds: b.alertThresholds,
          })),
        )
        .returning();

      return {
        copied: inserted.length,
        skipped: prevBudgets.length - inserted.length,
        items: inserted.map(serializeBudget),
      };
    });

    res.status(200).json({
      success: true,
      message: `Copied ${result.copied} budget(s) from ${previousStart}.`,
      data: result,
    });
  } catch (error) {
    console.error("Copy previous budgets error:", error);
    res.status(500).json({
      success: false,
      message: "Unable to copy previous period budgets.",
    });
  }
}
