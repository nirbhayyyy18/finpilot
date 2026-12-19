import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  real,
  jsonb,
  timestamp,
  index,
  check,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { anomalyTypeEnum } from "./enums.js";
import { users } from "./users.js";
import { transactions } from "./transactions.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

const anomalyTransactionOwnershipCheck = sql`
  (
    "anomalies"."transaction_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "anomalies"."transaction_id"
        AND t.user_id = ${currentUserId}
    )
  )
`;

export const anomalies = pgTable(
  "anomalies",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    transactionId: uuid("transaction_id").references(
      () => transactions.id,
      { onDelete: "set null" },
    ),

    type: anomalyTypeEnum("type").notNull(),

    severity: text("severity").notNull(),

    score: real("score"),

    explanation: jsonb("explanation").$type<Record<string, unknown>>(),

    status: text("status").notNull(),

    userFeedback: text("user_feedback"),

    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_anom_user_status").on(
      table.userId,
      table.status,
      table.createdAt.desc(),
    ),

    check(
      "anomalies_score_range",
      sql`${table.score} IS NULL OR (${table.score} >= 0 AND ${table.score} <= 1)`,
    ),

    pgPolicy("anomalies_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("anomalies_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${anomalyTransactionOwnershipCheck}
      `,
    }),

    pgPolicy("anomalies_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${anomalyTransactionOwnershipCheck}
      `,
    }),

    pgPolicy("anomalies_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
