
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  jsonb,
  bigint,
  real,
  date,
  timestamp,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const insights = pgTable(
  "insights",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    kind: text("kind").notNull(),

    title: text("title").notNull(),

    body: text("body").notNull(),

    data: jsonb("data").$type<Record<string, unknown>>(),

    impactMinor: bigint("impact_minor", {
      mode: "bigint",
    }),

    rankScore: real("rank_score"),

    periodStart: date("period_start", {
      mode: "string",
    }),

    periodEnd: date("period_end", {
      mode: "string",
    }),

    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),

    seenAt: timestamp("seen_at", {
      withTimezone: true,
      mode: "date",
    }),
  },
  (table) => [
    index("idx_insights_user").on(table.userId),

    pgPolicy("insights_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("insights_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("insights_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("insights_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
