import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  bigint,
  integer,
  date,
  index,
  check,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

// Transaction-local authenticated user context.
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const loans = pgTable(
  "loans",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    name: text("name").notNull(),

    principalMinor: bigint("principal_minor", {
      mode: "bigint",
    }).notNull(),

    rateBps: integer("rate_bps").notNull(),

    tenureMonths: integer("tenure_months").notNull(),

    emiMinor: bigint("emi_minor", {
      mode: "bigint",
    }).notNull(),

    startDate: date("start_date", {
      mode: "string",
    }).notNull(),
  },
  (table) => [
    // Performance index for user-specific loan queries.
    index("idx_loans_user").on(table.userId),

    // Data integrity constraints.
    check(
      "loans_principal_positive",
      sql`${table.principalMinor} > 0`,
    ),

    check(
      "loans_rate_non_negative",
      sql`${table.rateBps} >= 0`,
    ),

    check(
      "loans_tenure_positive",
      sql`${table.tenureMonths} > 0`,
    ),

    check(
      "loans_emi_positive",
      sql`${table.emiMinor} > 0`,
    ),

    // Row Level Security policies.
    pgPolicy("loans_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("loans_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("loans_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("loans_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
