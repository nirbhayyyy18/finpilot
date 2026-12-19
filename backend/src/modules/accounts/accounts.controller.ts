
import type { Request, Response } from "express";
import { and, desc, eq, isNull, isNotNull } from "drizzle-orm";

import { withUserContext } from "../../db/with-user-context.js";
import { accounts, transactions } from "../../db/schema/index.js";

import {
  createAccountSchema,
  updateAccountSchema,
  accountIdSchema,
  accountListQuerySchema,
} from "./accounts.validation.js";

// ---------------------------------------------
// Validation Error Handler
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
// Account Serializer
// ---------------------------------------------

function serializeAccount(account: typeof accounts.$inferSelect) {
  return {
    ...account,
    openingBalanceMinor: account.openingBalanceMinor.toString(),
    creditLimitMinor: account.creditLimitMinor?.toString() ?? null,
  };
}

// ---------------------------------------------
// Account ID Validator
// ---------------------------------------------

function getAccountId(req: Request, res: Response): string | null {
  const parsed = accountIdSchema.safeParse(req.params.id);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid account ID.",
    });

    return null;
  }

  return parsed.data;
}

// ---------------------------------------------
// CREATE ACCOUNT
// POST /api/accounts
// ---------------------------------------------

export async function createAccount(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = createAccountSchema.safeParse(req.body);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const [account] = await withUserContext(userId, async (tx) => {
      return tx
        .insert(accounts)
        .values({
          userId,
          name: input.name,
          type: input.type,
          institution: input.institution ?? null,
          last4: input.last4 ?? null,

          openingBalanceMinor:
            input.openingBalanceMinor === undefined
              ? 0n
              : BigInt(input.openingBalanceMinor),

          currency: input.currency ?? "INR",

          isLiability:
            input.isLiability ??
            (input.type === "credit_card" || input.type === "loan"),
          billingCycleDay: input.billingCycleDay ?? null,
          dueDay: input.dueDay ?? null,
          creditLimitMinor: input.creditLimitMinor ? BigInt(input.creditLimitMinor) : null,
          includeInNetWorth: input.includeInNetWorth ?? true,
        })
        .returning();
    });

    if (!account) {
      res.status(500).json({
        success: false,
        message: "Account creation failed.",
      });

      return;
    }

    res.status(201).json({
      success: true,
      message: "Account created successfully.",
      data: serializeAccount(account),
    });
  } catch (error) {
    console.error("Create account error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to create account.",
    });
  }
}

// ---------------------------------------------
// GET ALL ACCOUNTS
// GET /api/accounts
// ---------------------------------------------

export async function getAccounts(
  req: Request,
  res: Response,
): Promise<void> {
  const query = accountListQuerySchema.safeParse(req.query);

  if (!query.success) {
    sendValidationError(query.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;

    const result = await withUserContext(userId, async (tx) => {
      const conditions = [eq(accounts.userId, userId)];

      // By default, return only active accounts.
      // includeArchived=true returns both active and archived accounts.

      if (!query.data.includeArchived) {
        conditions.push(isNull(accounts.archivedAt));
      }

      return tx
        .select()
        .from(accounts)
        .where(and(...conditions))
        .orderBy(desc(accounts.id));
    });

    res.status(200).json({
      success: true,
      message: "Accounts fetched successfully.",
      count: result.length,
      data: result.map(serializeAccount),
    });
  } catch (error) {
    console.error("Get accounts error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to fetch accounts.",
    });
  }
}

// ---------------------------------------------
// GET ACCOUNT BY ID
// GET /api/accounts/:id
// ---------------------------------------------

export async function getAccountById(
  req: Request,
  res: Response,
): Promise<void> {
  const accountId = getAccountId(req, res);

  if (!accountId) return;

  try {
    const userId = req.auth!.id;

    const account = await withUserContext(userId, async (tx) => {
      const [result] = await tx
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.userId, userId),
          ),
        )
        .limit(1);

      return result;
    });

    if (!account) {
      res.status(404).json({
        success: false,
        message: "Account not found.",
      });

      return;
    }

    res.status(200).json({
      success: true,
      message: "Account fetched successfully.",
      data: serializeAccount(account),
    });
  } catch (error) {
    console.error("Get account error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to fetch account.",
    });
  }
}

// ---------------------------------------------
// UPDATE ACCOUNT
// PATCH /api/accounts/:id
// ---------------------------------------------

export async function updateAccount(
  req: Request,
  res: Response,
): Promise<void> {
  const accountId = getAccountId(req, res);

  if (!accountId) return;

  const parsed = updateAccountSchema.safeParse(req.body);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    // Build update object with only provided fields.
    // Convert openingBalanceMinor from string to bigint.

    const updates = {
      ...(input.name !== undefined && {
        name: input.name,
      }),

      ...(input.type !== undefined && {
        type: input.type,
      }),

      ...(input.institution !== undefined && {
        institution: input.institution,
      }),

      ...(input.last4 !== undefined && {
        last4: input.last4,
      }),

      ...(input.openingBalanceMinor !== undefined && {
        openingBalanceMinor: BigInt(input.openingBalanceMinor),
      }),

      ...(input.currency !== undefined && {
        currency: input.currency,
      }),

      ...(input.isLiability !== undefined && {
        isLiability: input.isLiability,
      }),

      ...(input.type !== undefined &&
        input.isLiability === undefined && {
          isLiability:
            input.type === "credit_card" || input.type === "loan",
        }),

      ...(input.billingCycleDay !== undefined && {
        billingCycleDay: input.billingCycleDay,
      }),

      ...(input.dueDay !== undefined && {
        dueDay: input.dueDay,
      }),

      ...(input.creditLimitMinor !== undefined && {
        creditLimitMinor: input.creditLimitMinor === null ? null : BigInt(input.creditLimitMinor),
      }),

      ...(input.includeInNetWorth !== undefined && {
        includeInNetWorth: input.includeInNetWorth,
      }),
    };

    const [account] = await withUserContext(userId, async (tx) => {
      return tx
        .update(accounts)
        .set(updates)
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.userId, userId),
            isNull(accounts.archivedAt),
          ),
        )
        .returning();
    });

    if (!account) {
      res.status(404).json({
        success: false,
        message: "Active account not found.",
      });

      return;
    }

    res.status(200).json({
      success: true,
      message: "Account updated successfully.",
      data: serializeAccount(account),
    });
  } catch (error) {
    console.error("Update account error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to update account.",
    });
  }
}

// ---------------------------------------------
// ARCHIVE ACCOUNT
// PATCH /api/accounts/:id/archive
// ---------------------------------------------

export async function archiveAccount(
  req: Request,
  res: Response,
): Promise<void> {
  const accountId = getAccountId(req, res);

  if (!accountId) return;

  try {
    const userId = req.auth!.id;

    const [account] = await withUserContext(userId, async (tx) => {
      return tx
        .update(accounts)
        .set({
          archivedAt: new Date(),
        })
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.userId, userId),
            isNull(accounts.archivedAt),
          ),
        )
        .returning();
    });

    if (!account) {
      res.status(404).json({
        success: false,
        message: "Active account not found.",
      });

      return;
    }

    res.status(200).json({
      success: true,
      message: "Account archived successfully.",
      data: serializeAccount(account),
    });
  } catch (error) {
    console.error("Archive account error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to archive account.",
    });
  }
}

// ---------------------------------------------
// RESTORE ACCOUNT
// PATCH /api/accounts/:id/restore
// ---------------------------------------------

export async function restoreAccount(
  req: Request,
  res: Response,
): Promise<void> {
  const accountId = getAccountId(req, res);

  if (!accountId) return;

  try {
    const userId = req.auth!.id;

    const [account] = await withUserContext(userId, async (tx) => {
      return tx
        .update(accounts)
        .set({
          archivedAt: null,
        })
        .where(
          and(
            eq(accounts.id, accountId),
            eq(accounts.userId, userId),
            isNotNull(accounts.archivedAt),
          ),
        )
        .returning();
    });

    if (!account) {
      res.status(404).json({
        success: false,
        message: "Archived account not found.",
      });

      return;
    }

    res.status(200).json({
      success: true,
      message: "Account restored successfully.",
      data: serializeAccount(account),
    });
  } catch (error) {
    console.error("Restore account error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to restore account.",
    });
  }
}

export async function getCardSummary(req: Request, res: Response): Promise<void> {
  const accountId = getAccountId(req, res);
  if (!accountId) return;

  try {
    const userId = req.auth!.id;
    const summary = await withUserContext(userId, async (tx) => {
      const [acc] = await tx
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)))
        .limit(1);
      if (!acc) return null;

      const cycleDay = acc.billingCycleDay ?? 1;
      const now = new Date();
      let cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.min(cycleDay, 28)));
      if (cycleStart > now) {
        cycleStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, Math.min(cycleDay, 28)));
      }

      const allTxns = await tx
        .select({ amountMinor: transactions.amountMinor, direction: transactions.direction, occurredAt: transactions.occurredAt, isTransfer: transactions.isTransfer })
        .from(transactions)
        .where(and(eq(transactions.accountId, accountId), eq(transactions.userId, userId), isNull(transactions.deletedAt)));

      let outstandingMinor = acc.openingBalanceMinor;
      let currentCycleSpendMinor = 0n;
      for (const t of allTxns) {
        outstandingMinor += t.direction === "debit" ? t.amountMinor : -t.amountMinor;
        if (t.direction === "debit" && !t.isTransfer && t.occurredAt >= cycleStart) {
          currentCycleSpendMinor += t.amountMinor;
        }
      }
      if (outstandingMinor < 0n) outstandingMinor = 0n;

      const limitMinor = acc.creditLimitMinor ?? null;
      const utilizationPercent = limitMinor && limitMinor > 0n
        ? Number((outstandingMinor * 10000n) / limitMinor) / 100
        : null;

      const dueDay = acc.dueDay ?? 5;
      let nextDueDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), Math.min(dueDay, 28)));
      if (nextDueDate <= now) {
        nextDueDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, Math.min(dueDay, 28)));
      }
      const daysUntilDue = Math.ceil((nextDueDate.getTime() - now.getTime()) / 86_400_000);

      return {
        account: serializeAccount(acc),
        cycleStartDate: cycleStart.toISOString().slice(0, 10),
        currentCycleSpendMinor: currentCycleSpendMinor.toString(),
        outstandingMinor: outstandingMinor.toString(),
        creditLimitMinor: limitMinor?.toString() ?? null,
        utilizationPercent,
        highUtilizationWarning: utilizationPercent !== null && utilizationPercent > 30,
        nextDueDate: nextDueDate.toISOString().slice(0, 10),
        daysUntilDue,
        tip: "Paying the full statement balance before the due date avoids 36-42% annualized revolving interest.",
      };
    });

    if (!summary) {
      res.status(404).json({ success: false, message: "Credit card account not found." });
      return;
    }
    res.status(200).json({ success: true, data: summary });
  } catch (error) {
    console.error("Card summary error:", error);
    res.status(500).json({ success: false, message: "Unable to calculate card summary." });
  }
}
