
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  bigint,
  date,
  timestamp,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";
import { categories } from "./categories.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

const categoryOwnershipCheck = sql`
  ${sql.raw("category_id")} IS NULL
  OR EXISTS (
    SELECT 1
    FROM public.categories AS c
    WHERE c.id = ${sql.raw("category_id")}
      AND (c.user_id IS NULL OR c.user_id = ${currentUserId})
  )
`;

export const forecasts = pgTable(
  "forecasts",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    categoryId: uuid("category_id").references(
      () => categories.id,
      { onDelete: "set null" },
    ),

    targetMonth: date("target_month", {
      mode: "string",
    }).notNull(),

    yhatMinor: bigint("yhat_minor", {
      mode: "bigint",
    }).notNull(),

    lowerMinor: bigint("lower_minor", {
      mode: "bigint",
    }),

    upperMinor: bigint("upper_minor", {
      mode: "bigint",
    }),

    model: text("model").notNull(),

    modelVersion: text("model_version"),

    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    }).notNull().defaultNow(),
  },
  (table) => [
    index("idx_forecasts_user").on(table.userId),

    pgPolicy("forecasts_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("forecasts_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND (${categoryOwnershipCheck})
      `,
    }),

    pgPolicy("forecasts_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`
        ${table.userId} = ${currentUserId}
        AND (${categoryOwnershipCheck})
      `,
    }),

    pgPolicy("forecasts_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
