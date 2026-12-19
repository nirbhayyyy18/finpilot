
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  bigint,
  timestamp,
  index,
  check,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { groups } from "./groups.js";
import { users } from "./users.js";

const currentUserId = sql`NULLIF(current_setting('app.current_user_id', true), '')::uuid`;
const groupMember = sql`public.is_group_member("group_expenses"."group_id", ${currentUserId})`;
const groupAdmin = sql`public.is_group_admin("group_expenses"."group_id", ${currentUserId})`;

export const groupExpenses = pgTable(
  "group_expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),

    paidBy: uuid("paid_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),

    amountMinor: bigint("amount_minor", {
      mode: "bigint",
    }).notNull(),

    description: text("description").notNull(),

    occurredAt: timestamp("occurred_at", {
      withTimezone: true,
      mode: "date",
    }).notNull(),
  },
  (table) => [
    index("idx_group_expenses_group_occurred").on(
      table.groupId,
      table.occurredAt.desc(),
    ),

    check(
      "group_expenses_amount_positive",
      sql`${table.amountMinor} > 0`,
    ),
    pgPolicy("group_expenses_select_member", { for: "select", to: "finpilot_app", using: groupMember }),
    pgPolicy("group_expenses_insert_member", { for: "insert", to: "finpilot_app", withCheck: sql`${groupMember} AND public.is_group_member(${table.groupId}, ${table.paidBy})` }),
    pgPolicy("group_expenses_update_payer_admin", { for: "update", to: "finpilot_app", using: sql`${groupMember} AND (${table.paidBy} = ${currentUserId} OR ${groupAdmin})`, withCheck: sql`${groupMember} AND (${table.paidBy} = ${currentUserId} OR ${groupAdmin}) AND public.is_group_member(${table.groupId}, ${table.paidBy})` }),
    pgPolicy("group_expenses_delete_admin", { for: "delete", to: "finpilot_app", using: sql`public.is_group_admin(${table.groupId}, ${currentUserId})` }),
  ],
).enableRLS();
