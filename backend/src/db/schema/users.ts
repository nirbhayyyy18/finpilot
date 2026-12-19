
import { sql } from "drizzle-orm";

import {
  boolean,
  customType,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uuid,
  bigint,
} from "drizzle-orm/pg-core";

import {
  createdAtColumn,
  updatedAtColumn,
  deletedAtColumn,
} from "./columns.js";

// PostgreSQL CITEXT support for case-insensitive email
const citext = customType<{ data: string }>({
  dataType() {
    return "citext";
  },
});

// Request-scoped authenticated user ID
const currentUserId = sql`
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
`;

// Users table — authentication security handled separately
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),

  email: citext("email").notNull().unique(),

  passwordHash: text("password_hash"),

  fullName: text("full_name"),

  googleSub: text("google_sub").unique(),

  emailVerifiedAt: timestamp("email_verified_at", {
    withTimezone: true,
  }),

  isDemo: boolean("is_demo").notNull().default(false),

  role: text("role").notNull(),

  totpSecretEnc: text("totp_secret_enc"),

  createdAt: createdAtColumn(),

  updatedAt: updatedAtColumn(),

  deletedAt: deletedAtColumn(),
});

// User financial profiles — protected with RLS
export const userProfiles = pgTable(
  "user_profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),

    monthlyIncomeMinor: bigint("monthly_income_minor", {
      mode: "bigint",
    }),

    currency: text("currency").notNull().default("INR"),

    locale: text("locale"),

    timezone: text("timezone"),

    riskProfile: text("risk_profile"),

    taxRegime: text("tax_regime"),

    maskAmounts: boolean("mask_amounts").notNull().default(false),

    onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),

    lowBalanceThresholdMinor: bigint("low_balance_threshold_minor", { mode: "bigint" }),

    notificationPrefs: jsonb("notification_prefs").$type<
      Record<string, unknown>
    >(),
  },
  (table) => [
    pgPolicy("user_profiles_select_own", {
      for: "select",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("user_profiles_insert_own", {
      for: "insert",
      to: "finpilot_app",
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("user_profiles_update_own", {
      for: "update",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
      withCheck: sql`${table.userId} = ${currentUserId}`,
    }),

    pgPolicy("user_profiles_delete_own", {
      for: "delete",
      to: "finpilot_app",
      using: sql`${table.userId} = ${currentUserId}`,
    }),
  ],
).enableRLS();
