
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  date,
  bigint,
  boolean,
  integer,
  uniqueIndex,
  check,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { budgetPeriodEnum } from "./enums.js";
import { users } from "./users.js";
import { categories } from "./categories.js";

// Transaction-local authenticated user context.
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

// Budget category must be NULL (overall budget),
// a system category, or a category owned by the current user.
const categoryOwnershipCheck = sql`
  (
    "budgets"."category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "budgets"."category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = ${currentUserId}
        )
    )
  )
`;

export const budgets = pgTable(
  "budgets",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    // NULL represents an overall budget.
    categoryId: uuid("category_id").references(() => categories.id, {
      onDelete: "cascade",
    }),

    period: budgetPeriodEnum("period").notNull(),

    month: date("month", { mode: "string" }).notNull(),

    limitMinor: bigint("limit_minor", {
      mode: "bigint",
    }).notNull(),

    rollover: boolean("rollover").notNull().default(false),

    alertThresholds: integer("alert_thresholds")
      .array()
      .notNull()
      .default(sql`'{50,80,100}'::integer[]`),
  },
  (table) => [
    // One overall budget per user per month.
    uniqueIndex("uq_budgets_user_overall_month")
      .on(table.userId, table.month)
      .where(sql`${table.categoryId} IS NULL`),

    // One budget per category per user per month.
    uniqueIndex("uq_budgets_user_category_month")
      .on(table.userId, table.categoryId, table.month)
      .where(sql`${table.categoryId} IS NOT NULL`),

    // Positive budget limit required.
    check(
      "budgets_limit_positive",
      sql`${table.limitMinor} > 0`,
    ),

    // Additional ownership lookup index.
    index("idx_budgets_user").on(table.userId),

    // Users can read only their own budgets.
    pgPolicy("budgets_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    // Users can create budgets only for themselves
    // and use only accessible categories.
    pgPolicy("budgets_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${categoryOwnershipCheck}
      `,
    }),

    // Users can update only their own budgets
    // and cannot assign another user's private category.
    pgPolicy("budgets_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${categoryOwnershipCheck}
      `,
    }),

    // Users can delete only their own budgets.
    pgPolicy("budgets_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
