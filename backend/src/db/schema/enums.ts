import { pgEnum } from "drizzle-orm/pg-core";

// Financial account types
export const accountTypeEnum = pgEnum("account_type", [
  "bank",
  "credit_card",
  "wallet",
  "cash",
  "loan",
  "investment",
]);

// Transaction category kinds
export const categoryKindEnum = pgEnum("category_kind", [
  "expense",
  "income",
  "transfer",
]);

// Transaction categorization sources
export const categorySourceEnum = pgEnum("category_source", [
  "rule",
  "user_rule",
  "ml",
  "llm",
  "user",
]);

// Recurring transaction status
export const recurringStatusEnum = pgEnum("recurring_status", [
  "detected",
  "confirmed",
  "dismissed",
  "ended",
]);

// Recurring transaction types
export const recurringKindEnum = pgEnum("recurring_kind", [
  "subscription",
  "bill",
  "emi",
  "salary",
]);

// Statement ingestion status
export const ingestionStatusEnum = pgEnum("ingestion_status", [
  "queued",
  "parsing",
  "categorizing",
  "review",
  "committed",
  "failed",
]);

// Individual ingestion row status
export const ingestionRowStatusEnum = pgEnum("ingestion_row_status", [
  "pending",
  "accepted",
  "rejected",
  "duplicate",
]);

// AI conversation message roles
export const chatRoleEnum = pgEnum("chat_role", [
  "user",
  "assistant",
  "tool",
]);

// Anomaly types
export const anomalyTypeEnum = pgEnum("anomaly_type", [
  "spike",
  "duplicate",
  "new_merchant",
  "price_hike",
]);

// Transaction debit/credit direction
export const transactionDirectionEnum = pgEnum("transaction_direction", [
  "debit",
  "credit",
]);

// Merchant matching strategies
export const merchantMatchTypeEnum = pgEnum("merchant_match_type", [
  "exact",
  "contains",
  "regex",
]);

// Budget periods
export const budgetPeriodEnum = pgEnum("budget_period", [
  "weekly",
  "monthly",
  "yearly",
]);