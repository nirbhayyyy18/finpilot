import test from "node:test";
import assert from "node:assert/strict";
import {
  categorizeTransaction,
  cleanIndianMerchantDescription,
  normalizeMerchantText,
  tokenSetSimilarity,
} from "../../src/modules/categorization/categorization.service.js";

const rules = [
  { pattern: "swiggy", matchType: "contains" as const, categoryId: "food", priority: 10 },
  { pattern: "^UBER\\s*TRIP", matchType: "regex" as const, categoryId: "travel", priority: 20 },
  { pattern: "NETFLIX", matchType: "exact" as const, categoryId: "entertainment", priority: 5 },
];

test("normalizes Indian merchant descriptions consistently", () => {
  assert.equal(normalizeMerchantText("  UPI/Swiggy*Order-123 "), "upi swiggy order 123");
});

test("matches user rules by priority and supports contains", () => {
  const match = categorizeTransaction({ merchantName: "Swiggy", description: "UPI payment", rules });
  assert.equal(match?.categoryId, "food");
  assert.equal(match?.source, "user_rule");
});

test("evaluates regex rules instead of silently skipping them", () => {
  const match = categorizeTransaction({ merchantName: "Uber Trip", description: "UPI debit", rules });
  assert.equal(match?.categoryId, "travel");
  assert.equal(match?.matchedBy, "regex");
});

test("matches merchant directory canonical names and aliases", () => {
  const match = categorizeTransaction({
    merchantName: "BigBasket",
    description: "UPI purchase",
    merchants: [{ id: "m1", canonicalName: "Big Basket", aliases: ["BigBasket", "BB Daily"], defaultCategoryId: "groceries" }],
  });
  assert.equal(match?.categoryId, "groceries");
  assert.equal(match?.source, "rule");
});

test("classifies common Indian transactions into default taxonomy without custom rules", () => {
  const cats = [
    { id: "c-food", name: "Food & Dining", kind: "expense" },
    { id: "c-groc", name: "Groceries", kind: "expense" },
    { id: "c-trans", name: "Transport", kind: "expense" },
    { id: "c-bills", name: "Bills & Utilities", kind: "expense" },
    { id: "c-sal", name: "Salary", kind: "income" },
  ];
  assert.equal(categorizeTransaction({ description: "UPI-ZOMATO-1234", direction: "debit", categories: cats })?.categoryId, "c-food");
  assert.equal(categorizeTransaction({ description: "UPI-ZEPTO-GROCERY", direction: "debit", categories: cats })?.categoryId, "c-groc");
  assert.equal(categorizeTransaction({ description: "UBER TRIP MUMBAI", direction: "debit", categories: cats })?.categoryId, "c-trans");
  assert.equal(categorizeTransaction({ description: "AIRTEL POSTPAID BILL", direction: "debit", categories: cats })?.categoryId, "c-bills");
  assert.equal(categorizeTransaction({ description: "NEFT TECHCORP SALARY", direction: "credit", categories: cats })?.categoryId, "c-sal");
});

test("returns no category when no rule or merchant mapping matches", () => {
  assert.equal(categorizeTransaction({ merchantName: "Unknown Store", description: "UPI payment", rules }), null);
});

test("cleans Indian UPI prefixes/VPAs/refs and fuzzy-matches merchant directory", () => {
  const cleaned = cleanIndianMerchantDescription("UPI-SWIGGY-swiggy@icici-4382910-Order");
  assert.equal(cleaned, "swiggy");
  assert.ok(tokenSetSimilarity("swiggy bangalore", "swiggy") >= 0.9);

  const match = categorizeTransaction({
    description: "UPI-BIGBASKET-bb@okaxis-99221133",
    merchants: [{ id: "m1", canonicalName: "BigBasket", aliases: ["BB Daily"], defaultCategoryId: "groceries" }],
  });
  assert.equal(match?.categoryId, "groceries");
  assert.equal(match?.source, "rule");
});

test("classifies common Indian transactions into default taxonomy without custom rules", () => {
  const cats = [
    { id: "c-food", name: "Food & Dining", kind: "expense" },
    { id: "c-groc", name: "Groceries", kind: "expense" },
    { id: "c-trans", name: "Transport", kind: "expense" },
    { id: "c-bills", name: "Bills & Utilities", kind: "expense" },
    { id: "c-sal", name: "Salary", kind: "income" },
  ];
  assert.equal(categorizeTransaction({ description: "UPI-ZOMATO-1234", direction: "debit", categories: cats })?.categoryId, "c-food");
  assert.equal(categorizeTransaction({ description: "UPI-ZEPTO-GROCERY", direction: "debit", categories: cats })?.categoryId, "c-groc");
  assert.equal(categorizeTransaction({ description: "UBER TRIP MUMBAI", direction: "debit", categories: cats })?.categoryId, "c-trans");
  assert.equal(categorizeTransaction({ description: "AIRTEL POSTPAID BILL", direction: "debit", categories: cats })?.categoryId, "c-bills");
  assert.equal(categorizeTransaction({ description: "NEFT TECHCORP SALARY", direction: "credit", categories: cats })?.categoryId, "c-sal");
});
