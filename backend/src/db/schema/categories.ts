
import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  type AnyPgColumn,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { categoryKindEnum } from "./enums.js";
import { users } from "./users.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // NULL means system-wide category.
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "cascade",
    }),

    // Self-referencing foreign key for nested categories.
    parentId: uuid("parent_id").references(
      (): AnyPgColumn => categories.id,
      { onDelete: "set null" },
    ),

    name: text("name").notNull(),

    icon: text("icon"),

    color: text("color"),

    kind: categoryKindEnum("kind").notNull(),
  },
  (table) => [
    // All authenticated users can read system categories.
    // Users can also read their own custom categories.
    pgPolicy("categories_select_accessible", {
      for: "select",
      to: "finpilot_app",
      using: sql`
        ${table.userId} IS NULL
        OR ${table.userId} = ${currentUserId}
      `,
    }),

    // Users can create only their own custom categories.
    pgPolicy("categories_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    // Users can update only their own custom categories.
    // They cannot convert their categories into system categories.
    pgPolicy("categories_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    // Users can delete only their own custom categories.
    pgPolicy("categories_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
