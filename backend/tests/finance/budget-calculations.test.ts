import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateBudgetAmounts,
  calculateBudgetPaceAndProjection,
  getPreviousPeriodStart,
  suggestBudgetLimitMinor,
} from "../../src/modules/budgets/budget-calculations.js";

test("budget rollover finds previous weekly, monthly and yearly periods", () => {
  assert.equal(getPreviousPeriodStart("weekly", "2026-12-14"), "2026-12-07");
  assert.equal(getPreviousPeriodStart("monthly", "2026-12-01"), "2026-11-01");
  assert.equal(getPreviousPeriodStart("yearly", "2026-01-01"), "2025-01-01");
});

test("rollover increases the effective limit and preserves unused funds", () => {
  const result = calculateBudgetAmounts(10000n, 3000n, 2000n);
  assert.equal(result.effectiveLimitMinor, 12000n);
  assert.equal(result.remainingMinor, 9000n);
  assert.equal(result.exceededMinor, 0n);
  assert.equal(result.percentageUsed, 25);
  assert.equal(result.isExceeded, false);
});

test("rollover never carries overspending as a negative amount", () => {
  const result = calculateBudgetAmounts(10000n, 13000n, 0n);
  assert.equal(result.remainingMinor, 0n);
  assert.equal(result.exceededMinor, 3000n);
  assert.equal(result.isExceeded, true);
});

test("budget calculations reject invalid amounts", () => {
  assert.throws(() => calculateBudgetAmounts(0n, 0n, 0n));
  assert.throws(() => calculateBudgetAmounts(100n, -1n, 0n));
  assert.throws(() => getPreviousPeriodStart("daily", "2026-12-01"));
});

test("budget pace and projection compute idealToday and projected spend", () => {
  const result = calculateBudgetPaceAndProjection({
    effectiveLimitMinor: 300000n,
    spentMinor: 150000n,
    periodStart: new Date("2026-11-01T00:00:00.000Z"),
    periodEnd: new Date("2026-12-01T00:00:00.000Z"),
    now: new Date("2026-11-15T12:00:00.000Z"), // day 15 of 30
    upcomingRecurringMinor: 20000n,
  });
  assert.equal(result.totalDays, 30);
  assert.equal(result.elapsedDays, 15);
  assert.equal(result.remainingDays, 15);
  assert.equal(result.idealTodayMinor, 150000n);
  assert.equal(result.projectedMinor, 320000n);
  assert.equal(result.isOverPace, false);
});

test("suggestBudgetLimitMinor uses median plus 10 percent buffer", () => {
  assert.equal(suggestBudgetLimitMinor([]), 0n);
  assert.equal(suggestBudgetLimitMinor([0n, 0n]), 0n);
  // median of [10000, 20000, 30000] = 20000 -> +10% = 22000
  assert.equal(suggestBudgetLimitMinor([30000n, 10000n, 20000n]), 22000n);
});
