
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  timestamp,
  bigint,
  char,
  text,
  real,
  boolean,
  check,
  index,
  uniqueIndex,
  pgPolicy,
} from "drizzle-orm/pg-core";

import {
  transactionDirectionEnum,
  categorySourceEnum,
} from "./enums.js";

import {
  createdAtColumn,
  updatedAtColumn,
  deletedAtColumn,
} from "./columns.js";

import { users } from "./users.js";
import { accounts } from "./accounts.js";
import { categories } from "./categories.js";
import { merchants } from "./merchants.js";

// Transaction-local authenticated user context.
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

// Verify that the referenced account belongs to the current user.
const accountOwnershipCheck = sql`
  EXISTS (
    SELECT 1
    FROM public.accounts AS a
    WHERE a.id = ${sql.raw('"transactions"."account_id"')}
      AND a.user_id = ${currentUserId}
  )
`;

// Category must be either a system category or belong to current user.
const categoryOwnershipCheck = sql`
  (
    "transactions"."category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "transactions"."category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = ${currentUserId}
        )
    )
  )
`;

// Main transactions table.
export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),

    occurredAt: timestamp("occurred_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),

    amountMinor: bigint("amount_minor", {
      mode: "bigint",
    }).notNull(),

    direction: transactionDirectionEnum("direction").notNull(),

    currency: char("currency", { length: 3 })
      .notNull()
      .default("INR"),

    rawDescription: text("raw_description").notNull(),

    merchantId: uuid("merchant_id").references(
      () => merchants.id,
      { onDelete: "set null" },
    ),

    merchantName: text("merchant_name"),

    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),

    categoryConfidence: real("category_confidence"),

    categorySource: categorySourceEnum("category_source"),

    needsReview: boolean("needs_review")
      .notNull()
      .default(false),

    isTransfer: boolean("is_transfer")
      .notNull()
      .default(false),

    transferPairId: uuid("transfer_pair_id"),

    recurringSeriesId: uuid("recurring_series_id"),

    ingestionId: uuid("ingestion_id"),

    dedupeHash: text("dedupe_hash"),

    notes: text("notes"),

    createdAt: createdAtColumn(),

    updatedAt: updatedAtColumn(),

    deletedAt: deletedAtColumn(),
  },
  (table) => [
    check(
      "transactions_amount_positive",
      sql`${table.amountMinor} > 0`,
    ),

    uniqueIndex("uq_transactions_user_account_dedupe").on(
      table.userId,
      table.accountId,
      table.dedupeHash,
    ),

    index("idx_txn_user_date")
      .on(table.userId, table.occurredAt.desc())
      .where(sql`${table.deletedAt} IS NULL`),

    index("idx_txn_user_cat_date").on(
      table.userId,
      table.categoryId,
      table.occurredAt.desc(),
    ),

    index("idx_txn_review")
      .on(table.userId)
      .where(sql`${table.needsReview} = true`),

    index("idx_txn_desc_trgm")
      .using("gin", sql`${table.rawDescription} gin_trgm_ops`),

    // SELECT only the authenticated user's transactions.
    pgPolicy("transactions_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    // INSERT only transactions with valid ownership relationships.
    pgPolicy("transactions_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${accountOwnershipCheck}
        AND ${categoryOwnershipCheck}
      `,
    }),

    // UPDATE cannot change transaction ownership or relationships.
    pgPolicy("transactions_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${accountOwnershipCheck}
        AND ${categoryOwnershipCheck}
      `,
    }),

    // DELETE only the authenticated user's transactions.
    pgPolicy("transactions_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

// Split transactions across multiple categories.
export const transactionSplits = pgTable(
  "transaction_splits",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),

    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),

    amountMinor: bigint("amount_minor", {
      mode: "bigint",
    }).notNull(),
  },
  (table) => [
    // Split must belong to an accessible parent transaction.
    pgPolicy("transaction_splits_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = ${table.transactionId}
            AND t.user_id = ${currentUserId}
        )
      `,
    }),

    pgPolicy("transaction_splits_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = ${table.transactionId}
            AND t.user_id = ${currentUserId}
        )
        AND EXISTS (
          SELECT 1
          FROM public.categories AS c
          WHERE c.id = ${table.categoryId}
            AND (
              c.user_id IS NULL
              OR c.user_id = ${currentUserId}
            )
        )
      `,
    }),

    pgPolicy("transaction_splits_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = ${table.transactionId}
            AND t.user_id = ${currentUserId}
        )
      `,
      withCheck: sql`
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = ${table.transactionId}
            AND t.user_id = ${currentUserId}
        )
        AND EXISTS (
          SELECT 1
          FROM public.categories AS c
          WHERE c.id = ${table.categoryId}
            AND (
              c.user_id IS NULL
              OR c.user_id = ${currentUserId}
            )
        )
      `,
    }),

    pgPolicy("transaction_splits_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = ${table.transactionId}
            AND t.user_id = ${currentUserId}
        )
      `,
    }),
  ],
).enableRLS();
