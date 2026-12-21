import { sql } from "drizzle-orm";
import {
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./users.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    tokenHash: text("token_hash").notNull(),

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    usedAt: timestamp("used_at", {
      withTimezone: true,
    }),

    createdAt: timestamp("created_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("idx_password_reset_tokens_user").on(table.userId),
    index("idx_password_reset_tokens_expires").on(table.expiresAt),
    uniqueIndex("uq_password_reset_tokens_hash").on(table.tokenHash),

    pgPolicy("password_reset_tokens_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
    pgPolicy("password_reset_tokens_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),
    pgPolicy("password_reset_tokens_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),
    pgPolicy("password_reset_tokens_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
