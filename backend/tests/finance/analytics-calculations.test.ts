import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateFinancialHealthScore,
  calculateSavingsRatePercent,
  csvEscapeCell,
  groupTopCategoriesWithOthers,
} from "../../src/modules/insights/analytics-calculations.js";

test("calculateFinancialHealthScore computes weighted 0-100 score and component breakdown", () => {
  const result = calculateFinancialHealthScore({
    monthlyIncomeMinor: 1000000n,
    monthlyExpenseMinor: 750000n, // 25% savings -> 30/30
    budgetsTotal: 4,
    budgetsWithinLimit: 4, // 25/25
    liquidBalanceMinor: 4500000n, // 6x 750000 -> 20/20
    avgMonthlyExpenseMinor: 750000n,
    monthlyDebtAndCardDueMinor: 150000n, // 15% <= 20% -> 15/15
    last3MonthsExpensesMinor: [750000n, 750000n, 750000n], // CV=0 -> 10/10
  });
  assert.equal(result.totalScore, 100);
  assert.equal(result.grade, "excellent");
  assert.equal(result.components.length, 5);
});

test("calculateFinancialHealthScore uses neutral 12 for budget adherence when no budgets exist", () => {
  const result = calculateFinancialHealthScore({
    monthlyIncomeMinor: 0n,
    monthlyExpenseMinor: 100000n,
    budgetsTotal: 0,
    budgetsWithinLimit: 0,
    liquidBalanceMinor: 0n,
    avgMonthlyExpenseMinor: 100000n,
    monthlyDebtAndCardDueMinor: 0n,
    last3MonthsExpensesMinor: [100000n, 100000n, 100000n],
  });
  const budgetComp = result.components.find((c) => c.key === "budget_adherence");
  assert.equal(budgetComp?.score, 12);
});

test("calculateSavingsRatePercent returns null when income is zero", () => {
  assert.equal(calculateSavingsRatePercent(0n, 5000n), null);
  assert.equal(calculateSavingsRatePercent(10000n, 8000n), 20);
});

test("groupTopCategoriesWithOthers caps at maxCategories and rolls remainder into Others", () => {
  const items = Array.from({ length: 10 }, (_, idx) => ({
    categoryId: `cat-${idx}`,
    categoryName: `Category ${idx}`,
    expenseMinor: BigInt((10 - idx) * 1000),
    count: 1,
  }));
  const grouped = groupTopCategoriesWithOthers(items, 8);
  assert.equal(grouped.categories.length, 9);
  assert.equal(grouped.categories[8]?.categoryName, "Others");
  assert.equal(grouped.categories[8]?.expenseMinor, "3000");
});

test("csvEscapeCell neutralizes spreadsheet formulas and escapes quotes", () => {
  assert.equal(csvEscapeCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(csvEscapeCell("Swiggy"), '"Swiggy"');
});
