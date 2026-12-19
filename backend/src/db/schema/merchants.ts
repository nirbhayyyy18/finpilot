import { sql } from "drizzle-orm";

import {
  pgTable,
  uuid,
  text,
  pgPolicy,
} from "drizzle-orm/pg-core";

import { categories } from "./categories.js";

const currentUserId = sql`NULLIF(current_setting('app.current_user_id', true), '')::uuid`;

// Global merchant directory (shared across users).
export const merchants = pgTable("merchants", {
  id: uuid("id").primaryKey().defaultRandom(),

  canonicalName: text("canonical_name").notNull().unique(),

  aliases: text("aliases").array().notNull().default([]),

  defaultCategoryId: uuid("default_category_id").references(
    () => categories.id,
    { onDelete: "set null" },
  ),

  logoUrl: text("logo_url"),

  website: text("website"),
}, (_table) => [
  pgPolicy("merchants_select_all", { for: "select", to: "finpilot_app", using: sql`true` }),
  pgPolicy("merchants_insert_admin", { for: "insert", to: "finpilot_app", withCheck: sql`public.is_finpilot_admin(${currentUserId})` }),
  pgPolicy("merchants_update_admin", { for: "update", to: "finpilot_app", using: sql`public.is_finpilot_admin(${currentUserId})`, withCheck: sql`public.is_finpilot_admin(${currentUserId})` }),
  pgPolicy("merchants_delete_admin", { for: "delete", to: "finpilot_app", using: sql`public.is_finpilot_admin(${currentUserId})` }),
]).enableRLS();