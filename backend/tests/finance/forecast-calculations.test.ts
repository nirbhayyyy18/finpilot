import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateMape,
  computeMonthlySpendForecast,
} from "../../src/modules/insights/forecast-calculations.js";

test("computeMonthlySpendForecast uses cold-start mean with +/-30% band for <3 months", () => {
  const result = computeMonthlySpendForecast([100000n, 200000n]);
  assert.equal(result.model, "cold-start-mean");
  assert.equal(result.yhatMinor, 150000n);
  assert.equal(result.lowerMinor, 105000n);
  assert.equal(result.upperMinor, 195000n);
});

test("computeMonthlySpendForecast uses weighted moving average for 3-11 months", () => {
  const result = computeMonthlySpendForecast([100000n, 100000n, 120000n, 140000n, 160000n]);
  // WMA favors recent trend (0.5*160 + 0.3*140 + 0.2*120 = 146k) over simple avg (140k)
  assert.equal(result.model, "weighted-moving-average");
  assert.equal(result.yhatMinor, 146000n);
  assert.ok(result.lowerMinor <= result.yhatMinor);
  assert.ok(result.upperMinor >= result.yhatMinor);
});

test("computeMonthlySpendForecast runs rolling-origin backtest for 12+ months", () => {
  const series = [
    100000n, 105000n, 110000n, 102000n, 108000n, 115000n,
    120000n, 118000n, 125000n, 130000n, 128000n, 135000n,
    140000n, 142000n,
  ];
  const result = computeMonthlySpendForecast(series, 1);
  assert.ok(["seasonal-wma-blend", "weighted-moving-average", "moving-average-baseline"].includes(result.model));
  assert.ok(result.yhatMinor > 0n);
  assert.ok(result.backtestMape !== null);
});

test("calculateMape computes mean absolute percentage error cleanly", () => {
  const mape = calculateMape([100, 200], [110, 180]);
  assert.equal(mape, 10);
});
