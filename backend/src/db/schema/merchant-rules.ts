
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  integer,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { merchantMatchTypeEnum } from "./enums.js";
import { users } from "./users.js";
import { categories } from "./categories.js";
import { transactions } from "./transactions.js";

// Transaction-local authenticated user context.
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

// Category must be a system category or belong to the current user.
const categoryOwnershipCheck = sql`
  EXISTS (
    SELECT 1
    FROM public.categories AS c
    WHERE c.id = "merchant_rules"."category_id"
      AND (
        c.user_id IS NULL
        OR c.user_id = ${currentUserId}
      )
  )
`;

// If a source transaction is provided, it must belong to the current user.
const transactionOwnershipCheck = sql`
  (
    "merchant_rules"."created_from_txn_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "merchant_rules"."created_from_txn_id"
        AND t.user_id = ${currentUserId}
    )
  )
`;

// User-specific merchant categorization rules.
export const merchantRules = pgTable(
  "merchant_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    pattern: text("pattern").notNull(),

    matchType: merchantMatchTypeEnum("match_type").notNull(),

    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),

    merchantName: text("merchant_name"),

    priority: integer("priority").notNull().default(0),

    createdFromTxnId: uuid("created_from_txn_id").references(
      () => transactions.id,
      { onDelete: "set null" },
    ),
  },
  (table) => [
    // Indexes for ownership filtering and foreign-key operations.
    index("idx_merchant_rules_user").on(table.userId),

    index("idx_merchant_rules_category").on(table.categoryId),

    index("idx_merchant_rules_source_txn").on(
      table.createdFromTxnId,
    ),

    // Users can read only their own merchant rules.
    pgPolicy("merchant_rules_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    // Users can create rules only for themselves,
    // using an accessible category and their own source transaction.
    pgPolicy("merchant_rules_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${categoryOwnershipCheck}
        AND ${transactionOwnershipCheck}
      `,
    }),

    // Users can update only their own rules.
    // Ownership and related references are validated after the update.
    pgPolicy("merchant_rules_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${categoryOwnershipCheck}
        AND ${transactionOwnershipCheck}
      `,
    }),

    // Users can delete only their own merchant rules.
    pgPolicy("merchant_rules_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
