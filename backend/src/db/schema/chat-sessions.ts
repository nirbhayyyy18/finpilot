import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  timestamp,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    title: text("title"),

    summary: text("summary"),

    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),

    updatedAt: timestamp("updated_at", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_chat_sessions_user").on(table.userId),

    pgPolicy("chat_sessions_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("chat_sessions_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("chat_sessions_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("chat_sessions_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
