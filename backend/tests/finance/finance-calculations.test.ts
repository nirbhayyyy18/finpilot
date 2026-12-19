import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateEmiMinor, calculateTotalInterestMinor, medianBigInt } from "../../src/modules/planning/finance-calculations.js";

describe("FinPilot finance calculations", () => {
  it("calculates zero-interest EMI without floating point drift", () => {
    assert.equal(calculateEmiMinor(120000n, 0, 12), 10000n);
  });
  it("calculates positive-interest EMI and total interest", () => {
    const emi = calculateEmiMinor(1_000_000n, 1200, 12);
    assert.equal(emi, 88_849n);
    assert.ok(calculateTotalInterestMinor(emi, 12, 1_000_000n) > 0n);
  });
  it("rejects invalid loan inputs", () => {
    assert.throws(() => calculateEmiMinor(0n, 1000, 12), RangeError);
    assert.throws(() => calculateEmiMinor(1000n, -1, 12), RangeError);
    assert.throws(() => calculateEmiMinor(1000n, 1000, 0), RangeError);
  });
  it("calculates the median for odd and even sets", () => {
    assert.equal(medianBigInt([9n, 1n, 5n]), 5n);
    assert.equal(medianBigInt([8n, 2n, 4n, 6n]), 5n);
    assert.equal(medianBigInt([]), null);
  });
});
