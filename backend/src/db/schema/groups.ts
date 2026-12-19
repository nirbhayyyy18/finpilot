import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  primaryKey,
  index,
  check,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

const currentUserId = sql`NULLIF(current_setting('app.current_user_id', true), '')::uuid`;

export const groups = pgTable("groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
}, (table) => [
  // These names and predicates match the live database policies.
  pgPolicy("groups_select_member", {
    for: "select",
    to: "finpilot_app",
    using: sql`public.is_group_member(${table.id}, ${currentUserId})`,
  }),
  pgPolicy("groups_insert_creator", {
    for: "insert",
    to: "finpilot_app",
    withCheck: sql`${table.createdBy} = ${currentUserId}`,
  }),
  pgPolicy("groups_update_admin", {
    for: "update",
    to: "finpilot_app",
    using: sql`public.is_group_admin(${table.id}, ${currentUserId})`,
    withCheck: sql`public.is_group_admin(${table.id}, ${currentUserId})`,
  }),
  pgPolicy("groups_delete_admin", {
    for: "delete",
    to: "finpilot_app",
    using: sql`public.is_group_admin(${table.id}, ${currentUserId})`,
  }),
]).enableRLS();

export const groupMembers = pgTable(
  "group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.groupId, table.userId] }),
    index("idx_group_members_user_group").on(table.userId, table.groupId),
    check(
      "group_members_role_valid",
      sql`${table.role} IN ('admin', 'member')`,
    ),
    pgPolicy("group_members_select_group", {
      for: "select",
      to: "finpilot_app",
      using: sql`public.is_group_member(${table.groupId}, ${currentUserId})`,
    }),
    pgPolicy("group_members_insert_admin", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`public.is_group_admin(${table.groupId}, ${currentUserId})`,
    }),
    pgPolicy("group_members_update_admin", {
      for: "update",
      to: "finpilot_app",
      using: sql`public.is_group_admin(${table.groupId}, ${currentUserId})`,
      withCheck: sql`public.is_group_admin(${table.groupId}, ${currentUserId})`,
    }),
    pgPolicy("group_members_delete_admin", {
      for: "delete",
      to: "finpilot_app",
      using: sql`public.is_group_admin(${table.groupId}, ${currentUserId})`,
    }),
  ],
).enableRLS();
