
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  bigint,
  date,
  timestamp,
  index,
  check,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";
import { accounts } from "./accounts.js";
import { transactions } from "./transactions.js";
import { createdAtColumn } from "./columns.js";

// Transaction-local authenticated user context.
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

// Only the authenticated user's own account can be linked.
const linkedAccountOwnershipCheck = sql`
  (
    "goals"."linked_account_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.accounts AS a
      WHERE a.id = "goals"."linked_account_id"
        AND a.user_id = ${currentUserId}
    )
  )
`;

// Goal ownership is inherited through goal_id.
const contributionGoalOwnershipCheck = sql`
  EXISTS (
    SELECT 1
    FROM public.goals AS g
    WHERE g.id = "goal_contributions"."goal_id"
      AND g.user_id = ${currentUserId}
  )
`;

// A linked source transaction must belong to the same user.
const contributionTransactionOwnershipCheck = sql`
  (
    "goal_contributions"."source_txn_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "goal_contributions"."source_txn_id"
        AND t.user_id = ${currentUserId}
    )
  )
`;

export const goals = pgTable(
  "goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    name: text("name").notNull(),

    targetMinor: bigint("target_minor", {
      mode: "bigint",
    }).notNull(),

    savedMinor: bigint("saved_minor", {
      mode: "bigint",
    }).notNull().default(sql`0`),

    deadline: date("deadline", { mode: "string" }),

    linkedAccountId: uuid("linked_account_id").references(
      () => accounts.id,
      { onDelete: "set null" },
    ),

    status: text("status").notNull(),

    createdAt: createdAtColumn(),
  },
  (table) => [
    index("idx_goals_user").on(table.userId),

    check(
      "goals_target_positive",
      sql`${table.targetMinor} > 0`,
    ),

    check(
      "goals_saved_non_negative",
      sql`${table.savedMinor} >= 0`,
    ),

    pgPolicy("goals_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("goals_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${linkedAccountOwnershipCheck}
      `,
    }),

    pgPolicy("goals_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND ${linkedAccountOwnershipCheck}
      `,
    }),

    pgPolicy("goals_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

export const goalContributions = pgTable(
  "goal_contributions",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),

    amountMinor: bigint("amount_minor", {
      mode: "bigint",
    }).notNull(),

    occurredAt: timestamp("occurred_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),

    sourceTxnId: uuid("source_txn_id").references(
      () => transactions.id,
      { onDelete: "set null" },
    ),
  },
  (table) => [
    index("idx_goal_contributions_goal").on(table.goalId),
    index("idx_goal_contributions_source_txn").on(table.sourceTxnId),

    check(
      "goal_contributions_amount_positive",
      sql`${table.amountMinor} > 0`,
    ),

    pgPolicy("goal_contributions_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${contributionGoalOwnershipCheck}`,
    }),

    pgPolicy("goal_contributions_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${contributionGoalOwnershipCheck}
        AND ${contributionTransactionOwnershipCheck}
      `,
    }),

    pgPolicy("goal_contributions_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${contributionGoalOwnershipCheck}`,
      withCheck: sql`
        ${contributionGoalOwnershipCheck}
        AND ${contributionTransactionOwnershipCheck}
      `,
    }),

    pgPolicy("goal_contributions_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${contributionGoalOwnershipCheck}`,
    }),
  ],
).enableRLS();
