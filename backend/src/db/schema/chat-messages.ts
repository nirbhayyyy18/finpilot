
import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  jsonb,
  timestamp,
  index,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { chatRoleEnum } from "./enums.js";
import { chatSessions } from "./chat-sessions.js";

const chatMessageSessionOwnershipCheck = sql`
  EXISTS (
    SELECT 1
    FROM public.chat_sessions AS cs
    WHERE cs.id = "chat_messages"."session_id"
      AND cs.user_id =
        NULLIF(current_setting('app.current_user_id', true), '')::uuid
  )
`;

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    sessionId: uuid("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),

    role: chatRoleEnum("role").notNull(),

    content: text("content").notNull(),

    toolCalls: jsonb("tool_calls").$type<Record<string, unknown>[]>(),

    chartSpec: jsonb("chart_spec").$type<Record<string, unknown>>(),

    pendingAction: jsonb("pending_action").$type<Record<string, unknown>>(),

    createdAt: timestamp("created_at", {
      withTimezone: true,
      mode: "date",
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_chat_messages_session_created")
      .on(table.sessionId, table.createdAt),

    pgPolicy("chat_messages_select_own_session", {
      for: "select",
      to: "finpilot_app",
      using: chatMessageSessionOwnershipCheck,
    }),

    pgPolicy("chat_messages_insert_own_session", {
      for: "insert",
      to: "finpilot_app",
      withCheck: chatMessageSessionOwnershipCheck,
    }),

    pgPolicy("chat_messages_update_own_session", {
      for: "update",
      to: "finpilot_app",
      using: chatMessageSessionOwnershipCheck,
      withCheck: chatMessageSessionOwnershipCheck,
    }),

    pgPolicy("chat_messages_delete_own_session", {
      for: "delete",
      to: "finpilot_app",
      using: chatMessageSessionOwnershipCheck,
    }),
  ],
).enableRLS();
