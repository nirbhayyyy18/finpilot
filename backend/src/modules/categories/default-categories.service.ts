import { eq, isNull, or } from "drizzle-orm";
import type { db } from "../../db/index.js";
import { categories } from "../../db/schema/index.js";

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const DEFAULT_USER_CATEGORIES: Array<{
  name: string;
  kind: "expense" | "income" | "transfer";
  icon: string;
  color: string;
}> = [
  { name: "Food & Dining", kind: "expense", icon: "utensils", color: "#ef4444" },
  { name: "Groceries", kind: "expense", icon: "shopping-cart", color: "#22c55e" },
  { name: "Transport", kind: "expense", icon: "car", color: "#3b82f6" },
  { name: "Shopping", kind: "expense", icon: "shopping-bag", color: "#8b5cf6" },
  { name: "Bills & Utilities", kind: "expense", icon: "zap", color: "#f59e0b" },
  { name: "Subscriptions", kind: "expense", icon: "repeat", color: "#ec4899" },
  { name: "Housing", kind: "expense", icon: "home", color: "#06b6d4" },
  { name: "Healthcare", kind: "expense", icon: "heart-pulse", color: "#f43f5e" },
  { name: "Entertainment", kind: "expense", icon: "film", color: "#a855f7" },
  { name: "Education", kind: "expense", icon: "book-open", color: "#0ea5e9" },
  { name: "Investments", kind: "expense", icon: "trending-up", color: "#14b8a6" },
  { name: "Bank Charges & Fees", kind: "expense", icon: "landmark", color: "#64748b" },
  { name: "Other Expense", kind: "expense", icon: "circle-dot", color: "#94a3b8" },
  { name: "Salary", kind: "income", icon: "wallet", color: "#10b981" },
  { name: "Business & Freelance", kind: "income", icon: "briefcase", color: "#34d399" },
  { name: "Interest & Dividends", kind: "income", icon: "percent", color: "#2dd4bf" },
  { name: "Refunds & Cashback", kind: "income", icon: "rotate-ccw", color: "#84cc16" },
  { name: "Other Income", kind: "income", icon: "plus-circle", color: "#22c55e" },
  { name: "Transfers", kind: "transfer", icon: "arrow-left-right", color: "#64748b" },
];

/**
 * Ensures the authenticated user has access to a full India-first set of expense/income/transfer categories.
 * Idempotent: skips any category already present as a system category or user category.
 */
export async function ensureDefaultCategoriesForUser(tx: DbTx, userId: string) {
  const existing = await tx
    .select()
    .from(categories)
    .where(or(isNull(categories.userId), eq(categories.userId, userId)));

  const existingKeys = new Set(existing.map((c) => `${c.kind}:${c.name.toLowerCase()}`));
  const missing = DEFAULT_USER_CATEGORIES.filter(
    (def) => !existingKeys.has(`${def.kind}:${def.name.toLowerCase()}`),
  );

  if (missing.length === 0) {
    return existing;
  }

  const inserted = await tx
    .insert(categories)
    .values(
      missing.map((def) => ({
        userId,
        name: def.name,
        kind: def.kind,
        icon: def.icon,
        color: def.color,
      })),
    )
    .returning();

  return [...existing, ...inserted];
}
