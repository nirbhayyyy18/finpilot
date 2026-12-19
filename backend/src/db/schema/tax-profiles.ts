import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  bigint,
  jsonb,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const taxProfiles = pgTable(
  "tax_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    fy: text("fy").notNull(),

    grossMinor: bigint("gross_minor", {
      mode: "bigint",
  }),

  deductions: jsonb("deductions").$type<Record<string, unknown>>(),

  result: jsonb("result").$type<Record<string, unknown>>(),
},
(table) => [
  pgPolicy("tax_profiles_select_own", {
    for: "select",
    to: "finpilot_app",
    using: sql`${table.userId} = ${currentUserId}`,
  }),
  
  pgPolicy("tax_profiles_insert_own", {
    for: "insert",
    to: "finpilot_app",
    withCheck: sql`${table.userId} = ${currentUserId}`,
  }),
  
  pgPolicy("tax_profiles_update_own", {
    for: "update",
    to: "finpilot_app",
    using: sql`${table.userId} = ${currentUserId}`,
    withCheck: sql`${table.userId} = ${currentUserId}`,
  }),
  
  pgPolicy("tax_profiles_delete_own", {
    for: "delete",
    to: "finpilot_app",
    using: sql`${table.userId} = ${currentUserId}`,
  }),
],
).enableRLS();