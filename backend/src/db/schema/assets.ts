import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  date,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./users.js";
import { accounts } from "./accounts.js";
import { categories } from "./categories.js";
import { transactionDirectionEnum } from "./enums.js";

const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

export const assets = pgTable(
  "assets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").notNull(), // fd | mutual_fund | stock | gold | property | epf | ppf | other
    institution: text("institution"),
    currentValueMinor: bigint("current_value_minor", { mode: "bigint" }).notNull(),
    currency: char("currency", { length: 3 }).notNull().default("INR"),
    asOf: date("as_of", { mode: "string" }).notNull(),
    notes: text("notes"),
    archivedAt: timestamp("archived_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [
    pgPolicy("assets_select_own", { for: "select", to: "finpilot_app", using: sql`${table.userId} = ${currentUserId}` }),
    pgPolicy("assets_insert_own", { for: "insert", to: "finpilot_app", withCheck: sql`${table.userId} = ${currentUserId}` }),
    pgPolicy("assets_update_own", { for: "update", to: "finpilot_app", using: sql`${table.userId} = ${currentUserId}`, withCheck: sql`${table.userId} = ${currentUserId}` }),
    pgPolicy("assets_delete_own", { for: "delete", to: "finpilot_app", using: sql`${table.userId} = ${currentUserId}` }),
  ],
).enableRLS();

export const assetValuations = pgTable(
  "asset_valuations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assetId: uuid("asset_id").notNull().references(() => assets.id, { onDelete: "cascade" }),
    valueMinor: bigint("value_minor", { mode: "bigint" }).notNull(),
    asOf: date("as_of", { mode: "string" }).notNull(),
  },
  (table) => [
    pgPolicy("asset_valuations_own", {
      for: "all",
      to: "finpilot_app",
      using: sql`EXISTS (SELECT 1 FROM public.assets a WHERE a.id = ${table.assetId} AND a.user_id = ${currentUserId})`,
      withCheck: sql`EXISTS (SELECT 1 FROM public.assets a WHERE a.id = ${table.assetId} AND a.user_id = ${currentUserId})`,
    }),
  ],
).enableRLS();

export const netWorthSnapshots = pgTable(
  "net_worth_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    month: date("month", { mode: "string" }).notNull(),
    assetsMinor: bigint("assets_minor", { mode: "bigint" }).notNull(),
    liabilitiesMinor: bigint("liabilities_minor", { mode: "bigint" }).notNull(),
    breakdown: jsonb("breakdown").$type<Record<string, unknown>>(),
  },
  (table) => [
    uniqueIndex("uq_net_worth_snapshots_user_month").on(table.userId, table.month),
    pgPolicy("net_worth_snapshots_own", {
      for: "all",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();

export const scheduledTransactions = pgTable(
  "scheduled_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    amountMinor: bigint("amount_minor", { mode: "bigint" }).notNull(),
    direction: transactionDirectionEnum("direction").notNull(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    frequency: text("frequency").notNull(), // weekly | monthly | yearly
    dayOfMonth: integer("day_of_month"),
    nextRun: date("next_run", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    active: boolean("active").notNull().default(true),
  },
  (table) => [
    pgPolicy("scheduled_transactions_own", {
      for: "all",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
