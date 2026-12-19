
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  bigint,
  integer,
  real,
  date,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";

import {
  recurringStatusEnum,
  recurringKindEnum,
} from "./enums.js";

import { users } from "./users.js";
import { categories } from "./categories.js";

// Transaction-local authenticated user context.
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

// User-specific recurring transaction series.
export const recurringSeries = pgTable(
  "recurring_series",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    merchantName: text("merchant_name").notNull(),

    categoryId: uuid("category_id").references(
      () => categories.id,
      { onDelete: "set null" },
    ),

    avgAmountMinor: bigint("avg_amount_minor", {
      mode: "bigint",
    }).notNull(),

    intervalDays: integer("interval_days").notNull(),

    nextExpected: date("next_expected", {
      mode: "string",
    }),

    confidence: real("confidence"),

    status: recurringStatusEnum("status").notNull(),

    kind: recurringKindEnum("kind").notNull(),
  },
  (table) => [
    // Index for user-specific recurring series queries.
    index("idx_recurring_series_user").on(table.userId),

    // Users can read only their own recurring series.
    pgPolicy("recurring_series_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    // Users can create recurring series only for themselves.
    pgPolicy("recurring_series_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    // Users can update only their own recurring series.
    pgPolicy("recurring_series_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    // Users can delete only their own recurring series.
    pgPolicy("recurring_series_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
