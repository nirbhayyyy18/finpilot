import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  bigint,
  boolean,
  char,
  smallint,
  timestamp,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { accountTypeEnum } from "./enums.js";
import { users } from "./users.js";

// Request-scoped authenticated user ID.
// If context is missing, the expression evaluates to NULL.
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    name: text("name").notNull(),

    type: accountTypeEnum("type").notNull(),

    institution: text("institution"),

    last4: text("last4"),

    openingBalanceMinor: bigint("opening_balance_minor", {
      mode: "bigint",
    })
      .notNull()
      .default(sql`0`),

    currency: char("currency", { length: 3 })
      .notNull()
      .default("INR"),

    isLiability: boolean("is_liability")
      .notNull()
      .default(false),

    billingCycleDay: smallint("billing_cycle_day"),

    dueDay: smallint("due_day"),

    creditLimitMinor: bigint("credit_limit_minor", { mode: "bigint" }),

    includeInNetWorth: boolean("include_in_net_worth")
      .notNull()
      .default(true),

    archivedAt: timestamp("archived_at", {
      withTimezone: true,
      mode: "date",
    }),
  },
  (table) => [
    pgPolicy("accounts_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("accounts_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("accounts_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("accounts_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
