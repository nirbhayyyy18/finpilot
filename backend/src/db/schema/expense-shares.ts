
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  bigint,
  timestamp,
  primaryKey,
  index,
  check,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { groupExpenses } from "./group-expenses.js";
import { users } from "./users.js";

const currentUserId = sql`NULLIF(current_setting('app.current_user_id', true), '')::uuid`;
const shareGroupMembership = sql`EXISTS (
  SELECT 1 FROM public.group_expenses ge
  WHERE ge.id = "expense_shares"."expense_id"
    AND public.is_group_member(ge.group_id, ${currentUserId})
)`;
const shareManager = sql`public.is_group_expense_manager("expense_shares"."expense_id", ${currentUserId})`;
const shareSettlementActor = sql`EXISTS (
  SELECT 1 FROM public.group_expenses ge
  WHERE ge.id = "expense_shares"."expense_id"
    AND (
      "expense_shares"."user_id" = ${currentUserId}
      OR ge.paid_by = ${currentUserId}
      OR public.is_group_admin(ge.group_id, ${currentUserId})
    )
)`;
const shareRecipientIsMember = sql`public.is_group_expense_recipient_member("expense_shares"."expense_id", "expense_shares"."user_id")`;

export const expenseShares = pgTable(
  "expense_shares",
  {
    expenseId: uuid("expense_id")
      .notNull()
      .references(() => groupExpenses.id, { onDelete: "cascade" }),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    shareMinor: bigint("share_minor", {
      mode: "bigint",
    }).notNull(),

    settledAt: timestamp("settled_at", {
      withTimezone: true,
      mode: "date",
    }),
  },
  (table) => [
    primaryKey({ columns: [table.expenseId, table.userId] }),

    index("idx_expense_shares_user_expense").on(
      table.userId,
      table.expenseId,
    ),

    check(
      "expense_shares_amount_positive",
      sql`${table.shareMinor} > 0`,
    ),
    pgPolicy("expense_shares_select_group_member", { for: "select", to: "finpilot_app", using: shareGroupMembership }),
    pgPolicy("expense_shares_insert_payer_admin", { for: "insert", to: "finpilot_app", withCheck: sql`${shareGroupMembership} AND ${shareManager} AND ${shareRecipientIsMember}` }),
    pgPolicy("expense_shares_update_settlement", { for: "update", to: "finpilot_app", using: sql`${shareGroupMembership} AND ${shareSettlementActor}`, withCheck: sql`${shareGroupMembership} AND ${shareSettlementActor} AND ${shareRecipientIsMember}` }),
    pgPolicy("expense_shares_delete_payer_admin", { for: "delete", to: "finpilot_app", using: sql`${shareGroupMembership} AND ${shareManager}` }),
  ],
).enableRLS();
