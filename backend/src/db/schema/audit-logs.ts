import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  jsonb,
  inet,
  timestamp,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),

  userId: uuid("user_id").references(
    () => users.id,
    { onDelete: "set null" },
  ),

  action: text("action").notNull(),

  entity: text("entity").notNull(),

  entityId: uuid("entity_id"),

  ip: inet("ip"),

  meta: jsonb("meta").$type<Record<string, unknown>>(),

  createdAt: timestamp("created_at", {
    withTimezone: true,
    mode: "date",
  }).notNull().defaultNow(),
},
(table) => [
  pgPolicy("audit_logs_insert_own", {
    for: "insert",
    to: "finpilot_app",
    withCheck: sql`${table.userId} = ${currentUserId}`,
  }),
],
).enableRLS();