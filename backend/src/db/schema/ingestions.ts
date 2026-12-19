
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  real,
  timestamp,
  index,
  check,
  unique,
  pgPolicy,
} from "drizzle-orm/pg-core";

import {
  ingestionStatusEnum,
  ingestionRowStatusEnum,
} from "./enums.js";

import { users } from "./users.js";
import { accounts } from "./accounts.js";
import { categories } from "./categories.js";

// Transaction-local authenticated user context.
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

// Only allow an account owned by the authenticated user.
const ingestionAccountOwnershipCheck = sql`
  (
    "ingestions"."account_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.accounts AS a
      WHERE a.id = "ingestions"."account_id"
        AND a.user_id = ${currentUserId}
    )
  )
`;

// Verify ownership through the parent ingestion.
const ingestionRowParentOwnershipCheck = sql`
  EXISTS (
    SELECT 1
    FROM public.ingestions AS i
    WHERE i.id = "ingestion_rows"."ingestion_id"
      AND i.user_id = ${currentUserId}
  )
`;

// Proposed category must be system-owned or owned by this user.
const ingestionRowCategoryOwnershipCheck = sql`
  (
    "ingestion_rows"."proposed_category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "ingestion_rows"."proposed_category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = ${currentUserId}
        )
    )
  )
`;

export const ingestions = pgTable(
  "ingestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    accountId: uuid("account_id").references(
      () => accounts.id,
      { onDelete: "set null" },
    ),

    fileKey: text("file_key").notNull(),

    fileType: text("file_type").notNull(),

    bankDetected: text("bank_detected"),

    status: ingestionStatusEnum("status").notNull(),

    progress: integer("progress").notNull().default(0),

    totalRows: integer("total_rows"),

    error: text("error"),

    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    }).notNull().defaultNow(),

    completedAt: timestamp("completed_at", {
      withTimezone: true,
      mode: "date",
    }),
  },
  (table) => [
    index("idx_ingestions_user").on(table.userId),
    index("idx_ingestions_account").on(table.accountId),

    check(
      "ingestions_progress_range",
      sql`${table.progress} BETWEEN 0 AND 100`,
    ),

    check(
      "ingestions_total_rows_non_negative",
      sql`${table.totalRows} IS NULL OR ${table.totalRows} >= 0`,
    ),

    pgPolicy("ingestions_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("ingestions_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${ingestionAccountOwnershipCheck}
      `,
    }),

    pgPolicy("ingestions_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${ingestionAccountOwnershipCheck}
      `,
    }),

    pgPolicy("ingestions_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

export const ingestionRows = pgTable(
  "ingestion_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    ingestionId: uuid("ingestion_id")
      .notNull()
      .references(() => ingestions.id, { onDelete: "cascade" }),

    rowNo: integer("row_no").notNull(),

    raw: jsonb("raw").$type<Record<string, unknown>>(),

    parsed: jsonb("parsed").$type<Record<string, unknown>>(),

    proposedCategoryId: uuid("proposed_category_id").references(
      () => categories.id,
      { onDelete: "set null" },
    ),

    confidence: real("confidence"),

    status: ingestionRowStatusEnum("status").notNull(),
  },
  (table) => [
    index("idx_ingestion_rows_ingestion").on(table.ingestionId),
    index("idx_ingestion_rows_category").on(table.proposedCategoryId),

    unique("uq_ingestion_rows_ingestion_row")
      .on(table.ingestionId, table.rowNo),

    check(
      "ingestion_rows_row_no_positive",
      sql`${table.rowNo} > 0`,
    ),

    check(
      "ingestion_rows_confidence_range",
      sql`${table.confidence} IS NULL OR (${table.confidence} >= 0 AND ${table.confidence} <= 1)`,
    ),

    pgPolicy("ingestion_rows_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${ingestionRowParentOwnershipCheck}`,
    }),

    pgPolicy("ingestion_rows_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${ingestionRowParentOwnershipCheck}
        AND ${ingestionRowCategoryOwnershipCheck}
      `,
    }),

    pgPolicy("ingestion_rows_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${ingestionRowParentOwnershipCheck}`,
      withCheck: sql`
        ${ingestionRowParentOwnershipCheck}
        AND ${ingestionRowCategoryOwnershipCheck}
      `,
    }),

    pgPolicy("ingestion_rows_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${ingestionRowParentOwnershipCheck}`,
    }),
  ],
).enableRLS();
