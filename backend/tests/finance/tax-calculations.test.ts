import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateHraExemptionMinor,
  calculateProgressiveTax,
  compareTaxRegimes,
} from "../../src/modules/planning/tax-calculations.js";
import type { TaxConfigPayload } from "../../src/db/schema/tax-configs.js";

test("calculates progressive slabs, rebate and cess using integer minor units", () => {
  const result = calculateProgressiveTax({
    grossIncomeMinor: "10000000",
    deductionsMinor: "1000000",
    slabs: [
      { upToMinor: "5000000", rateBps: 0 },
      { upToMinor: "8000000", rateBps: 1000 },
      { upToMinor: null, rateBps: 2000 },
    ],
    rebate: { taxableIncomeLimitMinor: "7000000", maximumMinor: "250000" },
    cessBps: 400,
  });
  assert.equal(result.taxableIncomeMinor, "9000000");
  assert.equal(result.taxBeforeRebateMinor, "500000");
  assert.equal(result.rebateMinor, "0");
  assert.equal(result.cessMinor, "20000");
  assert.equal(result.estimatedTaxMinor, "520000");
});

test("rejects unordered or incomplete slabs", () => {
  assert.throws(() => calculateProgressiveTax({ grossIncomeMinor: "1000", slabs: [{ upToMinor: "500", rateBps: 100 }] }), /TAX_SLABS_DO_NOT_COVER_INCOME/);
  assert.throws(() => calculateProgressiveTax({ grossIncomeMinor: "1000", slabs: [{ upToMinor: "900", rateBps: 100 }, { upToMinor: "800", rateBps: 200 }] }), /INVALID_TAX_SLABS/);
});

test("calculates HRA exemption accurately for metro vs non-metro", () => {
  // Basic 6L (60,000,000 paise), HRA 2.4L, Rent 2.4L -> rent-10% = 1.8L, 50% metro = 3L => min = 1.8L
  const metro = calculateHraExemptionMinor({
    basicSalaryMinor: "60000000",
    actualHraMinor: "24000000",
    rentPaidMinor: "24000000",
    isMetro: true,
  });
  assert.equal(metro, 18000000n);

  // Non-metro with rent 3.6L -> rent-10%=3L, 40% non-metro=2.4L, actualHra=3L => min = 2.4L
  const nonMetro = calculateHraExemptionMinor({
    basicSalaryMinor: "60000000",
    actualHraMinor: "30000000",
    rentPaidMinor: "36000000",
    isMetro: false,
  });
  assert.equal(nonMetro, 24000000n);
});

test("compareTaxRegimes evaluates Old vs New FY2025-26 and surfaces remaining 80C", () => {
  const oldCfg: TaxConfigPayload = {
    standardDeductionMinor: "5000000",
    slabs: [
      { upToMinor: "25000000", rateBps: 0 },
      { upToMinor: "50000000", rateBps: 500 },
      { upToMinor: "100000000", rateBps: 2000 },
      { upToMinor: null, rateBps: 3000 },
    ],
    rebate: { taxableIncomeLimitMinor: "50000000", maximumMinor: "1250000" },
    cessBps: 400,
    deductionCaps: {
      sec80CMinor: "15000000",
      sec80DMinor: "10000000",
      sec80CCD1BMinor: "5000000",
      homeLoanInterestMinor: "20000000",
      hraAllowed: true,
    },
  };
  const newCfg: TaxConfigPayload = {
    standardDeductionMinor: "7500000",
    slabs: [
      { upToMinor: "40000000", rateBps: 0 },
      { upToMinor: "80000000", rateBps: 500 },
      { upToMinor: "120000000", rateBps: 1000 },
      { upToMinor: "160000000", rateBps: 1500 },
      { upToMinor: "200000000", rateBps: 2000 },
      { upToMinor: "240000000", rateBps: 2500 },
      { upToMinor: null, rateBps: 3000 },
    ],
    rebate: { taxableIncomeLimitMinor: "120000000", maximumMinor: "6000000" },
    cessBps: 400,
    deductionCaps: {
      sec80CMinor: "0",
      sec80DMinor: "0",
      sec80CCD1BMinor: "0",
      homeLoanInterestMinor: "0",
      hraAllowed: false,
    },
  };

  // ₹12L salaried -> New regime has 0 tax due to 75k std deduction + 87A rebate up to ₹12L taxable!
  const res12L = compareTaxRegimes({ grossSalaryMinor: "120000000", sec80CMinor: "10000000" }, oldCfg, newCfg);
  assert.equal(res12L.newRegime.estimatedTaxMinor, "0");
  assert.equal(res12L.recommendedRegime, "new");
  assert.equal(res12L.remaining80CMinor, "5000000");

  // ₹20L salaried with full deductions (1.5L 80C + 50k NPS + 50k 80D + 3L HRA + 2L home loan) -> Old regime wins
  const res20L = compareTaxRegimes({
    grossSalaryMinor: "200000000",
    basicSalaryMinor: "100000000",
    actualHraMinor: "40000000",
    rentPaidMinor: "40000000", // 4L - 1L = 3L
    isMetro: true,
    sec80CMinor: "15000000",
    sec80DMinor: "5000000",
    sec80CCD1BMinor: "5000000",
    homeLoanInterestMinor: "20000000",
  }, oldCfg, newCfg);
  assert.equal(res20L.recommendedRegime, "old");
  assert.ok(BigInt(res20L.savingsMinor) > 0n);
});
