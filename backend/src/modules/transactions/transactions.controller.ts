
import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";

import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
} from "drizzle-orm";
import { z } from "zod";

import { db } from "../../db/index.js";
import { withUserContext } from "../../db/with-user-context.js";

import {
  accounts,
  categories,
  transactions,
  transactionSplits,
  merchantRules,
  merchants,
} from "../../db/schema/index.js";
import { categorizeTransaction, categorizeWithCascade } from "../categorization/categorization.service.js";
import { ensureDefaultCategoriesForUser } from "../categories/default-categories.service.js";

import {
  createTransactionSchema,
  updateTransactionSchema,
  transactionIdSchema,
  transactionListQuerySchema,
} from "./transactions.validation.js";

// ---------------------------------------------
// DATABASE TRANSACTION TYPE
// ---------------------------------------------

type DbTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];

// ---------------------------------------------
// VALIDATION ERROR HANDLER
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
// TRANSACTION SERIALIZER
// ---------------------------------------------

function serializeTransaction(
  transaction: typeof transactions.$inferSelect,
) {
  return {
    ...transaction,
    amountMinor: transaction.amountMinor.toString(),
  };
}

// ---------------------------------------------
// TRANSACTION ID VALIDATOR
// ---------------------------------------------

function getTransactionId(
  req: Request,
  res: Response,
): string | null {
  const parsed = transactionIdSchema.safeParse(req.params.id);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invalid transaction ID.",
    });

    return null;
  }

  return parsed.data;
}

// ---------------------------------------------
// FIND ACTIVE ACCOUNT
// ---------------------------------------------

async function findActiveAccount(
  tx: DbTransaction,
  accountId: string,
  userId: string,
) {
  const [account] = await tx
    .select()
    .from(accounts)
    .where(
      and(
        eq(accounts.id, accountId),
        eq(accounts.userId, userId),
        isNull(accounts.archivedAt),
      ),
    )
    .limit(1);

  return account;
}

// ---------------------------------------------
// FIND ACCESSIBLE CATEGORY
// ---------------------------------------------

async function findAccessibleCategory(
  tx: DbTransaction,
  categoryId: string,
) {
  const [category] = await tx
    .select()
    .from(categories)
    .where(eq(categories.id, categoryId))
    .limit(1);

  return category;
}

// ---------------------------------------------
// CREATE TRANSACTION
// POST /api/transactions
// ---------------------------------------------


export async function createTransaction(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = createTransactionSchema.safeParse(req.body);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const result = await withUserContext(
      userId,
      async (tx) => {
        // Verify account ownership and active status.
        const account = await findActiveAccount(
          tx,
          input.accountId,
          userId,
        );

        if (!account) {
          return { error: "ACCOUNT_NOT_FOUND" as const };
        }

        // Verify normal transaction category if provided.
        if (input.categoryId) {
          const category = await findAccessibleCategory(
            tx,
            input.categoryId,
          );

          if (!category) {
            return { error: "CATEGORY_NOT_FOUND" as const };
          }

          if (category.kind !== "expense") {
            return { error: "INVALID_CATEGORY_TYPE" as const };
          }
        }

        // Verify all split categories.
        if (input.splits?.length) {
          const categoryIds = input.splits.map(
            (split) => split.categoryId,
          );

          const accessibleCategories = await tx
            .select({
              id: categories.id,
              kind: categories.kind,
            })
            .from(categories)
            .where(
              and(
                inArray(categories.id, categoryIds),
                or(isNull(categories.userId), eq(categories.userId, userId)),
              ),
            );

          if (accessibleCategories.length !== categoryIds.length) {
            return { error: "CATEGORY_NOT_FOUND" as const };
          }

          const allExpenseCategories = accessibleCategories.every(
            (category) => category.kind === "expense",
          );

          if (!allExpenseCategories) {
            return { error: "INVALID_CATEGORY_TYPE" as const };
          }
        }

        // Apply the user's rules and the shared merchant directory when the
        // caller has not explicitly selected a category.
        let automaticMatch = null as ReturnType<typeof categorizeTransaction>;
        if (!input.categoryId && !input.splits?.length) {
          const userCategories = await ensureDefaultCategoriesForUser(tx, userId);
          const rules = await tx.select().from(merchantRules)
            .where(eq(merchantRules.userId, userId))
            .orderBy(desc(merchantRules.priority));
          const merchantDirectory = await tx.select({
            id: merchants.id,
            canonicalName: merchants.canonicalName,
            aliases: merchants.aliases,
            defaultCategoryId: merchants.defaultCategoryId,
          }).from(merchants);
          automaticMatch = categorizeTransaction({
            merchantName: input.merchantName,
            description: input.rawDescription,
            direction: input.direction,
            rules,
            merchants: merchantDirectory,
            categories: userCategories,
          });
        }

        const resolvedCategoryId = input.splits?.length
          ? null
          : input.categoryId ?? automaticMatch?.categoryId ?? null;

        // Insert parent transaction.
        const [created] = await tx
          .insert(transactions)
          .values({
            userId,
            accountId: input.accountId,
            occurredAt: new Date(input.occurredAt),
            amountMinor: BigInt(input.amountMinor),
            direction: input.direction,
            currency: account.currency,
            rawDescription: input.rawDescription,
            merchantName: input.merchantName ?? null,
            categoryId: resolvedCategoryId,
            categorySource: input.categoryId ? "user" : automaticMatch?.source ?? null,
            categoryConfidence: input.categoryId ? 1 : automaticMatch?.confidence ?? null,
            needsReview: !input.splits?.length && !resolvedCategoryId,
            notes: input.notes ?? null,
            isTransfer: input.isTransfer ?? false,
          })
          .returning();

        if (!created) {
          throw new Error("Transaction creation failed.");
        }

        // Insert split allocations.
        let createdSplits: (typeof transactionSplits.$inferSelect)[] = [];

        if (input.splits?.length) {
          createdSplits = await tx
            .insert(transactionSplits)
            .values(
              input.splits.map((split) => ({
                transactionId: created.id,
                categoryId: split.categoryId,
                amountMinor: BigInt(split.amountMinor),
              })),
            )
            .returning();
        }

        return {
          data: created,
          splits: createdSplits,
        };
      },
    );

    // Handle expected errors.
    if ("error" in result) {
      switch (result.error) {
        case "ACCOUNT_NOT_FOUND":
          res.status(404).json({
            success: false,
            message: "Active account not found.",
          });
          return;

        case "CATEGORY_NOT_FOUND":
          res.status(404).json({
            success: false,
            message: "Category not found or not accessible.",
          });
          return;

        case "INVALID_CATEGORY_TYPE":
          res.status(400).json({
            success: false,
            message:
              "Only expense categories can be used for debit transactions.",
          });
          return;
      }
    }

    // Successful response.
    res.status(201).json({
      success: true,
      message: "Transaction created successfully.",
      data: {
        ...serializeTransaction(result.data),
        splits: result.splits.map((split) => ({
          id: split.id,
          transactionId: split.transactionId,
          categoryId: split.categoryId,
          amountMinor: split.amountMinor.toString(),
        })),
      },
    });
  } catch (error) {
    console.error("Create transaction error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to create transaction.",
    });
  }
}

// ---------------------------------------------
// GET ALL TRANSACTIONS
// GET /api/transactions
// ---------------------------------------------


export async function getTransactions(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = transactionListQuerySchema.safeParse(req.query);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const query = parsed.data;

    // Validate date range.
    if (
      query.from &&
      query.to &&
      new Date(query.from) > new Date(query.to)
    ) {
      res.status(400).json({
        success: false,
        message: "'from' date cannot be later than 'to' date.",
      });
      return;
    }

    const result = await withUserContext(
      userId,
      async (tx) => {
        const conditions = [
          eq(transactions.userId, userId),
          query.deletedOnly === "true" ? isNotNull(transactions.deletedAt) : isNull(transactions.deletedAt),
        ];

        if (query.accountId) {
          conditions.push(eq(transactions.accountId, query.accountId));
        }

        if (query.categoryId) {
          conditions.push(eq(transactions.categoryId, query.categoryId));
        }

        if (query.direction) {
          conditions.push(eq(transactions.direction, query.direction));
        }

        if (query.needsReview === "true") {
          conditions.push(eq(transactions.needsReview, true));
        } else if (query.needsReview === "false") {
          conditions.push(eq(transactions.needsReview, false));
        }

        if (query.isTransfer === "true") {
          conditions.push(eq(transactions.isTransfer, true));
        } else if (query.isTransfer === "false") {
          conditions.push(eq(transactions.isTransfer, false));
        }

        if (query.from) {
          conditions.push(
            gte(transactions.occurredAt, new Date(query.from)),
          );
        }

        if (query.to) {
          conditions.push(
            lte(transactions.occurredAt, new Date(query.to)),
          );
        }

        if (query.search) {
          const searchPattern = `%${query.search}%`;
          const matchingCategoryIds = tx
            .select({ id: categories.id })
            .from(categories)
            .where(ilike(categories.name, searchPattern));

          const matchingSplitTxnIds = tx
            .select({ transactionId: transactionSplits.transactionId })
            .from(transactionSplits)
            .innerJoin(categories, eq(transactionSplits.categoryId, categories.id))
            .where(ilike(categories.name, searchPattern));

          const searchCondition = or(
            ilike(transactions.rawDescription, searchPattern),
            ilike(transactions.merchantName, searchPattern),
            ilike(transactions.notes, searchPattern),
            inArray(transactions.categoryId, matchingCategoryIds),
            inArray(transactions.id, matchingSplitTxnIds),
          );

          if (searchCondition) {
            conditions.push(searchCondition);
          }
        }

        const whereCondition = and(...conditions);

        const [rows, totalResult] = await Promise.all([
          tx
            .select()
            .from(transactions)
            .where(whereCondition)
            .orderBy(desc(transactions.occurredAt))
            .limit(query.pageSize)
            .offset((query.page - 1) * query.pageSize),

          tx
            .select({
              total: count(),
            })
            .from(transactions)
            .where(whereCondition),
        ]);

        // Fetch splits for transactions on the current page.
        const splitRows = rows.length
          ? await tx
              .select({
                id: transactionSplits.id,
                transactionId: transactionSplits.transactionId,
                categoryId: transactionSplits.categoryId,
                amountMinor: transactionSplits.amountMinor,
                categoryName: categories.name,
                categoryIcon: categories.icon,
                categoryColor: categories.color,
              })
              .from(transactionSplits)
              .leftJoin(
                categories,
                eq(transactionSplits.categoryId, categories.id),
              )
              .where(
                inArray(
                  transactionSplits.transactionId,
                  rows.map((row) => row.id),
                ),
              )
          : [];

        // Group splits by parent transaction.
        const splitsByTransaction = new Map<
          string,
          typeof splitRows
        >();

        for (const split of splitRows) {
          const existing = splitsByTransaction.get(
            split.transactionId,
          ) ?? [];

          existing.push(split);

          splitsByTransaction.set(
            split.transactionId,
            existing,
          );
        }

        return {
          rows,
          total: totalResult[0]?.total ?? 0,
          splitsByTransaction,
        };
      },
    );

    res.status(200).json({
      success: true,
      message: "Transactions fetched successfully.",
      count: result.rows.length,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalRecords: result.total,
        totalPages: Math.ceil(
          result.total / query.pageSize,
        ),
      },
      data: result.rows.map((transaction) => ({
        ...serializeTransaction(transaction),
        splits: (
          result.splitsByTransaction.get(transaction.id) ?? []
        ).map((split) => ({
          id: split.id,
          transactionId: split.transactionId,
          categoryId: split.categoryId,
          amountMinor: split.amountMinor.toString(),
          category: {
            id: split.categoryId,
            name: split.categoryName,
            icon: split.categoryIcon,
            color: split.categoryColor,
          },
        })),
      })),
    });
  } catch (error) {
    console.error("Get transactions error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to fetch transactions.",
    });
  }
}

// ---------------------------------------------
// GET TRANSACTION BY ID
// GET /api/transactions/:id
// ---------------------------------------------


export async function getTransactionById(
  req: Request,
  res: Response,
): Promise<void> {
  const transactionId = getTransactionId(req, res);

  if (!transactionId) return;

  try {
    const userId = req.auth!.id;

    const result = await withUserContext(
      userId,
      async (tx) => {
        const [transaction] = await tx
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.id, transactionId),
              eq(transactions.userId, userId),
              isNull(transactions.deletedAt),
            ),
          )
          .limit(1);

        if (!transaction) {
          return null;
        }

        // Fetch split allocations with category details.
        const splits = await tx
          .select({
            id: transactionSplits.id,
            transactionId: transactionSplits.transactionId,
            categoryId: transactionSplits.categoryId,
            amountMinor: transactionSplits.amountMinor,
            categoryName: categories.name,
            categoryIcon: categories.icon,
            categoryColor: categories.color,
          })
          .from(transactionSplits)
          .leftJoin(
            categories,
            eq(transactionSplits.categoryId, categories.id),
          )
          .where(
            eq(transactionSplits.transactionId, transactionId),
          );

        return {
          transaction,
          splits,
        };
      },
    );

    if (!result) {
      res.status(404).json({
        success: false,
        message: "Transaction not found.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Transaction fetched successfully.",
      data: {
        ...serializeTransaction(result.transaction),
        splits: result.splits.map((split) => ({
          id: split.id,
          transactionId: split.transactionId,
          categoryId: split.categoryId,
          amountMinor: split.amountMinor.toString(),
          category: {
            id: split.categoryId,
            name: split.categoryName,
            icon: split.categoryIcon,
            color: split.categoryColor,
          },
        })),
      },
    });
  } catch (error) {
    console.error("Get transaction error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to fetch transaction.",
    });
  }
}

// ---------------------------------------------
// UPDATE TRANSACTION
// PATCH /api/transactions/:id
// ---------------------------------------------

export async function updateTransaction(
  req: Request,
  res: Response,
): Promise<void> {
  const transactionId = getTransactionId(req, res);

  if (!transactionId) return;

  const parsed = updateTransactionSchema.safeParse(req.body);

  if (!parsed.success) {
    sendValidationError(parsed.error, res);
    return;
  }

  try {
    const userId = req.auth!.id;
    const input = parsed.data;

    const result = await withUserContext(
      userId,
      async (tx) => {
        // 1. Find existing active transaction.
        const [existing] = await tx
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.id, transactionId),
              eq(transactions.userId, userId),
              isNull(transactions.deletedAt),
            ),
          )
          .limit(1);

        if (!existing) {
          return { error: "TRANSACTION_NOT_FOUND" as const };
        }

        // 2. Fetch existing splits.
        const existingSplits = await tx
          .select()
          .from(transactionSplits)
          .where(
            eq(transactionSplits.transactionId, transactionId),
          );

        const wasSplitTransaction = existingSplits.length > 0;
        const isReplacingSplits = input.splits !== undefined;

        // 3. Calculate final transaction values.
        const nextAccountId =
          input.accountId ?? existing.accountId;

        const nextAmount =
          input.amountMinor !== undefined
            ? BigInt(input.amountMinor)
            : existing.amountMinor;

        const nextDirection =
          input.direction ?? existing.direction;

        const nextIsTransfer =
          input.isTransfer ?? existing.isTransfer;

        // 4. Verify account and currency.
        let nextCurrency = existing.currency;

        if (input.accountId !== undefined) {
          const account = await findActiveAccount(
            tx,
            nextAccountId,
            userId,
          );

          if (!account) {
            return { error: "ACCOUNT_NOT_FOUND" as const };
          }

          nextCurrency = account.currency;
        }

        // 5. Validate split transaction rules.
        if (wasSplitTransaction || isReplacingSplits) {
          if (
            nextDirection !== "debit" ||
            nextIsTransfer ||
            (input.categoryId !== undefined &&
              input.categoryId !== null)
          ) {
            return { error: "INVALID_SPLIT_STATE" as const };
          }

          // Amount cannot change without updated split allocations.
          if (
            wasSplitTransaction &&
            input.amountMinor !== undefined &&
            !isReplacingSplits
          ) {
            return { error: "SPLITS_REQUIRED" as const };
          }
        }

        // 6. Validate normal parent category.
        // For split transactions, parent category must remain null.
        if (
          !isReplacingSplits &&
          !wasSplitTransaction &&
          input.categoryId !== undefined &&
          input.categoryId !== null
        ) {
          const category = await findAccessibleCategory(
            tx,
            input.categoryId,
          );

          if (!category) {
            return { error: "CATEGORY_NOT_FOUND" as const };
          }
        }

        // 7. Validate and prepare new splits.
        if (isReplacingSplits) {
          const splits = input.splits!;

          const splitTotal = splits.reduce(
            (total, split) =>
              total + BigInt(split.amountMinor),
            0n,
          );

          if (splitTotal !== nextAmount) {
            return { error: "INVALID_SPLIT_TOTAL" as const };
          }

          // Every split category must be accessible and an expense category.
          for (const split of splits) {
            const category = await findAccessibleCategory(
              tx,
              split.categoryId,
            );

            if (!category || category.kind !== "expense") {
              return {
                error: "INVALID_SPLIT_CATEGORY" as const,
              };
            }
          }
        }

        // 8. Build parent transaction update.
        const updates = {
          ...(input.accountId !== undefined && {
            accountId: input.accountId,
            currency: nextCurrency,
          }),

          ...(input.occurredAt !== undefined && {
            occurredAt: new Date(input.occurredAt),
          }),

          ...(input.amountMinor !== undefined && {
            amountMinor: nextAmount,
          }),

          ...(input.direction !== undefined && {
            direction: input.direction,
          }),

          ...(input.rawDescription !== undefined && {
            rawDescription: input.rawDescription,
          }),

          ...(input.merchantName !== undefined && {
            merchantName: input.merchantName,
          }),

          ...(input.categoryId !== undefined && {
            categoryId: input.categoryId,
          }),

          ...(input.notes !== undefined && {
            notes: input.notes,
          }),

          ...(input.isTransfer !== undefined && {
            isTransfer: input.isTransfer,
          }),

          // Split transactions never have a parent category.
          ...(isReplacingSplits && {
            categoryId: null,
          }),

          updatedAt: new Date(),
        };

        const [updated] = await tx
          .update(transactions)
          .set(updates)
          .where(
            and(
              eq(transactions.id, transactionId),
              eq(transactions.userId, userId),
              isNull(transactions.deletedAt),
            ),
          )
          .returning();

        if (!updated) {
          return { error: "TRANSACTION_NOT_FOUND" as const };
        }

        // 9. Replace splits atomically when supplied.
        if (isReplacingSplits) {
          await tx
            .delete(transactionSplits)
            .where(
              eq(transactionSplits.transactionId, transactionId),
            );

          await tx.insert(transactionSplits).values(
            input.splits!.map((split) => ({
              transactionId,
              categoryId: split.categoryId,
              amountMinor: BigInt(split.amountMinor),
            })),
          );
        }

        // 10. Fetch updated splits with category details.
        const updatedSplits = await tx
          .select({
            id: transactionSplits.id,
            transactionId: transactionSplits.transactionId,
            categoryId: transactionSplits.categoryId,
            amountMinor: transactionSplits.amountMinor,
            categoryName: categories.name,
            categoryIcon: categories.icon,
            categoryColor: categories.color,
          })
          .from(transactionSplits)
          .innerJoin(
            categories,
            eq(transactionSplits.categoryId, categories.id),
          )
          .where(
            eq(transactionSplits.transactionId, transactionId),
          );

        return {
          data: {
            transaction: updated,
            splits: updatedSplits.map((split) => ({
              id: split.id,
              transactionId: split.transactionId,
              categoryId: split.categoryId,
              amountMinor: split.amountMinor.toString(),
              category: {
                id: split.categoryId,
                name: split.categoryName,
                icon: split.categoryIcon,
                color: split.categoryColor,
              },
            })),
          },
        };
      },
    );

    // 11. Handle errors.
    if ("error" in result) {
      const errors = {
        TRANSACTION_NOT_FOUND: {
          status: 404,
          message: "Transaction not found.",
        },
        ACCOUNT_NOT_FOUND: {
          status: 404,
          message: "Active account not found.",
        },
        CATEGORY_NOT_FOUND: {
          status: 404,
          message: "Category not found or not accessible.",
        },
        INVALID_SPLIT_STATE: {
          status: 400,
          message:
            "Split transactions must remain debit transactions, cannot be transfers, and cannot have a parent category.",
        },
        SPLITS_REQUIRED: {
          status: 400,
          message:
            "Updated splits are required when changing the amount of a split transaction.",
        },
        INVALID_SPLIT_TOTAL: {
          status: 400,
          message:
            "The total of all split amounts must equal the transaction amount.",
        },
        INVALID_SPLIT_CATEGORY: {
          status: 400,
          message:
            "Every split must belong to an accessible expense category.",
        },
      } as const;

      const errorKey = result.error;

      if(!errorKey || !(errorKey in errors)) {
        res.status(500).json({
            success: false,
            message: "An unexpected transaction error occurred.",
        });
        return;
      }

      const errorResponse =
        errors[errorKey as keyof typeof errors];

      res.status(errorResponse.status).json({
        success: false,
        message: errorResponse.message,
      });

      return;
    }

    res.status(200).json({
      success: true,
      message: "Transaction updated successfully.",
      data: {
        ...serializeTransaction(result.data.transaction),
        splits: result.data.splits,
      },
    });
  } catch (error) {
    console.error("Update transaction error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to update transaction.",
    });
  }
}

// ---------------------------------------------
// DELETE TRANSACTION (SOFT DELETE)
// DELETE /api/transactions/:id
// ---------------------------------------------

export async function deleteTransaction(
  req: Request,
  res: Response,
): Promise<void> {
  const transactionId = getTransactionId(req, res);

  if (!transactionId) return;

  try {
    const userId = req.auth!.id;

    const [deleted] = await withUserContext(
      userId,
      async (tx) => {
        return tx
          .update(transactions)
          .set({
            deletedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(transactions.id, transactionId),
              eq(transactions.userId, userId),
              isNull(transactions.deletedAt),
            ),
          )
          .returning();
      },
    );

    if (!deleted) {
      res.status(404).json({
        success: false,
        message: "Transaction not found.",
      });

      return;
    }

    res.status(200).json({
      success: true,
      message: "Transaction deleted successfully.",
      data: serializeTransaction(deleted),
    });
  } catch (error) {
    console.error("Delete transaction error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to delete transaction.",
    });
  }
}

export async function restoreTransaction(req: Request, res: Response): Promise<void> {
  const transactionId = getTransactionId(req, res);
  if (!transactionId) return;
  try {
    const userId = req.auth!.id;
    const [restored] = await withUserContext(userId, (tx) =>
      tx
        .update(transactions)
        .set({ deletedAt: null, updatedAt: new Date() })
        .where(and(eq(transactions.id, transactionId), eq(transactions.userId, userId), isNotNull(transactions.deletedAt)))
        .returning(),
    );
    if (!restored) {
      res.status(404).json({ success: false, message: "Deleted transaction not found." });
      return;
    }
    res.status(200).json({ success: true, message: "Transaction restored.", data: serializeTransaction(restored) });
  } catch (error) {
    console.error("Restore transaction error:", error);
    res.status(500).json({ success: false, message: "Unable to restore transaction." });
  }
}

export async function bulkTransactions(req: Request, res: Response): Promise<void> {
  const schema = z.object({
    transactionIds: z.array(z.string().uuid()).min(1).max(200),
    action: z.enum(["recategorize", "delete", "restore"]),
    categoryId: z.string().uuid().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid bulk transaction request." });
    return;
  }
  if (parsed.data.action === "recategorize" && !parsed.data.categoryId) {
    res.status(400).json({ success: false, message: "categoryId is required for bulk recategorize." });
    return;
  }

  try {
    const userId = req.auth!.id;
    const countUpdated = await withUserContext(userId, async (tx) => {
      if (parsed.data.action === "delete") {
        const rows = await tx
          .update(transactions)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(and(eq(transactions.userId, userId), inArray(transactions.id, parsed.data.transactionIds), isNull(transactions.deletedAt)))
          .returning({ id: transactions.id });
        return rows.length;
      }
      if (parsed.data.action === "restore") {
        const rows = await tx
          .update(transactions)
          .set({ deletedAt: null, updatedAt: new Date() })
          .where(and(eq(transactions.userId, userId), inArray(transactions.id, parsed.data.transactionIds), isNotNull(transactions.deletedAt)))
          .returning({ id: transactions.id });
        return rows.length;
      }
      const rows = await tx
        .update(transactions)
        .set({ categoryId: parsed.data.categoryId!, categorySource: "user", categoryConfidence: 1, needsReview: false, updatedAt: new Date() })
        .where(and(eq(transactions.userId, userId), inArray(transactions.id, parsed.data.transactionIds), isNull(transactions.deletedAt)))
        .returning({ id: transactions.id });
      return rows.length;
    });
    res.status(200).json({ success: true, data: { action: parsed.data.action, updatedCount: countUpdated } });
  } catch (error) {
    console.error("Bulk transactions error:", error);
    res.status(500).json({ success: false, message: "Unable to complete bulk transaction action." });
  }
}

/** NL Quick-Add parser: e.g. "200 chai cash", "1.5k swiggy card" -> editable preview (PRD 11.17). */
export async function quickAddTransactionPreview(req: Request, res: Response): Promise<void> {
  const parsed = z.object({ text: z.string().trim().min(2).max(240) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Provide quick-add text like '200 chai cash'." });
    return;
  }

  const rawText = parsed.data.text;
  const amountMatch = rawText.match(/(\d+(?:\.\d+)?)\s*([kKlL])?\b/);
  if (!amountMatch) {
    res.status(400).json({ success: false, message: "Could not detect an amount in your quick-add text." });
    return;
  }
  const numeric = Number(amountMatch[1]);
  const suffix = (amountMatch[2] ?? "").toLowerCase();
  const multiplier = suffix === "k" ? 1_000 : suffix === "l" ? 100_000 : 1;
  const amountMinor = BigInt(Math.round(numeric * multiplier * 100));
  if (amountMinor <= 0n) {
    res.status(400).json({ success: false, message: "Amount must be positive." });
    return;
  }

  const isCredit = /\b(?:received|salary|refund|cashback|credit|got)\b/i.test(rawText);
  const direction = isCredit ? "credit" : "debit";
  const withoutAmount = rawText.replace(amountMatch[0], " ").replace(/\s+/g, " ").trim();

  try {
    const userId = req.auth!.id;
    const preview = await withUserContext(userId, async (tx) => {
      const userAccounts = await tx.select().from(accounts).where(and(eq(accounts.userId, userId), isNull(accounts.archivedAt)));
      let suggestedAccount = userAccounts[0] ?? null;
      if (/\bcash\b/i.test(rawText)) {
        suggestedAccount = userAccounts.find((a) => a.type === "cash") ?? suggestedAccount;
      } else if (/\b(?:card|cc|credit)\b/i.test(rawText)) {
        suggestedAccount = userAccounts.find((a) => a.type === "credit_card") ?? suggestedAccount;
      } else if (/\b(?:upi|bank|neft)\b/i.test(rawText)) {
        suggestedAccount = userAccounts.find((a) => a.type === "bank") ?? suggestedAccount;
      }

      const userCategories = await ensureDefaultCategoriesForUser(tx, userId);
      const rules = await tx.select().from(merchantRules).where(eq(merchantRules.userId, userId));
      const directory = await tx.select().from(merchants);
      const description = withoutAmount.replace(/\b(?:cash|upi|card|bank)\b/gi, " ").replace(/\s+/g, " ").trim() || rawText;
      const catMatch = categorizeTransaction({ merchantName: description, description: rawText, direction, rules, merchants: directory, categories: userCategories });

      return {
        occurredAt: new Date().toISOString(),
        amountMinor: amountMinor.toString(),
        direction,
        currency: suggestedAccount?.currency ?? "INR",
        rawDescription: description,
        merchantName: description.replace(/\b\w/g, (ch) => ch.toUpperCase()).slice(0, 80),
        accountId: suggestedAccount?.id ?? null,
        accountName: suggestedAccount?.name ?? null,
        categoryId: catMatch?.categoryId ?? null,
        categoryConfidence: catMatch?.confidence ?? null,
      };
    });

    res.status(200).json({ success: true, data: preview });
  } catch (error) {
    console.error("Quick-add preview error:", error);
    res.status(500).json({ success: false, message: "Unable to parse quick-add preview." });
  }
}

/** Detect and pair own-account transfers (debit A + credit B, same amount, <=2 days apart) (PRD 11.4). */
export async function detectOwnTransfers(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.auth!.id;
    const result = await withUserContext(userId, async (tx) => {
      const since = new Date();
      since.setUTCDate(since.getUTCDate() - 180);
      const rows = await tx
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.isTransfer, false), gte(transactions.occurredAt, since), isNull(transactions.deletedAt)));

      const debits = rows.filter((r) => r.direction === "debit");
      const credits = rows.filter((r) => r.direction === "credit");
      const usedCreditIds = new Set<string>();
      const hintRegex = /\b(?:self|credit card payment|billdesk|neft|imps|transfer|cc payment|payment received)\b/i;
      let paired = 0;

      for (const d of debits) {
        const match = credits.find((c) => {
          if (usedCreditIds.has(c.id)) return false;
          if (c.accountId === d.accountId) return false;
          if (c.amountMinor !== d.amountMinor || c.currency !== d.currency) return false;
          const diffDays = Math.abs(c.occurredAt.getTime() - d.occurredAt.getTime()) / 86_400_000;
          if (diffDays > 2) return false;
          return hintRegex.test(d.rawDescription) || hintRegex.test(c.rawDescription);
        });
        if (!match) continue;
        usedCreditIds.add(match.id);
        const pairId = randomUUID();
        await tx
          .update(transactions)
          .set({ isTransfer: true, transferPairId: pairId, updatedAt: new Date() })
          .where(and(eq(transactions.userId, userId), inArray(transactions.id, [d.id, match.id])));
        paired += 1;
      }

      return { pairedTransfers: paired };
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("Detect transfers error:", error);
    res.status(500).json({ success: false, message: "Unable to detect transfers." });
  }
}

/** Auto-categorizes all uncategorized / needs-review transactions using user rules, merchant directory, Indian keywords, and LLM fallback. */
export async function autoCategorizeTransactions(req: Request, res: Response): Promise<void> {
  try {
    const userId = req.auth!.id;
    const result = await withUserContext(userId, async (tx) => {
      const userCategories = await ensureDefaultCategoriesForUser(tx, userId);
      const rules = await tx.select().from(merchantRules).where(eq(merchantRules.userId, userId)).orderBy(desc(merchantRules.priority));
      const merchantDirectory = await tx
        .select({
          id: merchants.id,
          canonicalName: merchants.canonicalName,
          aliases: merchants.aliases,
          defaultCategoryId: merchants.defaultCategoryId,
        })
        .from(merchants);

      const pending = await tx
        .select({
          id: transactions.id,
          merchantName: transactions.merchantName,
          rawDescription: transactions.rawDescription,
          direction: transactions.direction,
          categoryId: transactions.categoryId,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            isNull(transactions.deletedAt),
            or(isNull(transactions.categoryId), eq(transactions.needsReview, true)),
          ),
        )
        .limit(2000);

      let categorized = 0;
      let clearedReview = 0;
      let llmUsed = 0;

      for (const txn of pending) {
        const match = await categorizeWithCascade({
          merchantName: txn.merchantName,
          description: txn.rawDescription,
          direction: txn.direction as "debit" | "credit",
          rules,
          merchants: merchantDirectory,
          categories: userCategories,
          allowLlm: llmUsed < 20,
        });
        if (!match) continue;
        if (match.matchedBy === "llm_fallback") llmUsed += 1;

        const stillNeedsReview = match.confidence < 0.7;
        await tx
          .update(transactions)
          .set({
            categoryId: txn.categoryId ?? match.categoryId,
            categorySource: match.source,
            categoryConfidence: match.confidence,
            needsReview: stillNeedsReview,
            updatedAt: new Date(),
          })
          .where(and(eq(transactions.id, txn.id), eq(transactions.userId, userId)));

        categorized += 1;
        if (!stillNeedsReview) clearedReview += 1;
      }

      return {
        scanned: pending.length,
        categorized,
        clearedReview,
      };
    });

    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("Auto-categorize transactions error:", error);
    res.status(500).json({ success: false, message: "Unable to auto-categorize transactions." });
  }
}
