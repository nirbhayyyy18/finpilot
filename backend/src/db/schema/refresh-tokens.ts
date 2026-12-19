import { sql } from "drizzle-orm";

import {
  pgTable,
  text,
  timestamp,
  uuid,
  index,
  uniqueIndex,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    tokenHash: text("token_hash").notNull(),

    familyId: uuid("family_id").notNull(),

    expiresAt: timestamp("expires_at", {
      withTimezone: true,
    }).notNull(),

    revokedAt: timestamp("revoked_at", {
      withTimezone: true,
    }),

    userAgent: text("user_agent"),

    ip: text("ip"),
  },
  (table) => [
    // Query and security indexes
    index("idx_refresh_tokens_user").on(table.userId),
    
    index("idx_refresh_tokens_family").on(table.familyId),
    
    index("idx_refresh_tokens_expires").on(table.expiresAt),
    
    uniqueIndex("idx_refresh_tokens_token_hash").on(
      table.tokenHash,
    ),
    
    // Row-level security policies
    pgPolicy("refresh_tokens_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
    
    pgPolicy("refresh_tokens_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),
    
    pgPolicy("refresh_tokens_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),
    
    pgPolicy("refresh_tokens_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),  
  ],
  ).enableRLS();
