import type { TaxConfigPayload } from "../../db/schema/tax-configs.js";

export interface TaxSlab {
  /** Exclusive upper bound for this slab in minor currency units; null means no upper bound. */
  upToMinor: string | null;
  /** Tax rate in basis points (1000 = 10%). */
  rateBps: number;
}

export interface TaxCalculationInput {
  grossIncomeMinor: string;
  deductionsMinor?: string;
  standardDeductionMinor?: string;
  slabs: TaxSlab[];
  rebate?: { taxableIncomeLimitMinor: string; maximumMinor: string };
  surchargeTiers?: Array<{ aboveMinor: string; rateBps: number }>;
  cessBps?: number;
}

export interface IndiaRegimeInput {
  grossSalaryMinor: string;
  basicSalaryMinor?: string;
  actualHraMinor?: string;
  rentPaidMinor?: string;
  isMetro?: boolean;
  sec80CMinor?: string;
  sec80DMinor?: string;
  sec80CCD1BMinor?: string;
  homeLoanInterestMinor?: string;
  otherDeductionsMinor?: string;
}

const parseNonNegative = (value: string, field: string): bigint => {
  if (!/^\d{1,18}$/.test(value)) throw new Error(`INVALID_${field.toUpperCase()}`);
  return BigInt(value);
};

const minBigInt = (a: bigint, b: bigint): bigint => (a < b ? a : b);

/** Calculate HRA exemption per Section 10(13A) / PRD 11.14. */
export function calculateHraExemptionMinor(input: {
  basicSalaryMinor: string;
  actualHraMinor: string;
  rentPaidMinor: string;
  isMetro: boolean;
}): bigint {
  const basic = parseNonNegative(input.basicSalaryMinor, "basic_salary");
  const actualHra = parseNonNegative(input.actualHraMinor, "actual_hra");
  const rentPaid = parseNonNegative(input.rentPaidMinor, "rent_paid");
  if (actualHra === 0n || basic === 0n || rentPaid === 0n) return 0n;
  const tenPercentBasic = (basic * 10n) / 100n;
  const rentExcess = rentPaid > tenPercentBasic ? rentPaid - tenPercentBasic : 0n;
  const metroCap = (basic * (input.isMetro ? 50n : 40n)) / 100n;
  return minBigInt(actualHra, minBigInt(rentExcess, metroCap));
}

/** Configurable progressive tax calculator. Tax slabs must be supplied for the selected FY/regime. */
export function calculateProgressiveTax(input: TaxCalculationInput) {
  const gross = parseNonNegative(input.grossIncomeMinor, "gross_income");
  const deductions = parseNonNegative(input.deductionsMinor ?? "0", "deductions");
  const standardDeduction = parseNonNegative(input.standardDeductionMinor ?? "0", "standard_deduction");
  if (!input.slabs.length || input.slabs.length > 20) throw new Error("INVALID_TAX_SLABS");
  let previous = 0n;
  let taxable = gross > deductions + standardDeduction ? gross - deductions - standardDeduction : 0n;
  let remaining = taxable;
  let tax = 0n;
  let lastWasOpen = false;
  for (const slab of input.slabs) {
    if (!Number.isInteger(slab.rateBps) || slab.rateBps < 0 || slab.rateBps > 10000 || lastWasOpen) throw new Error("INVALID_TAX_SLABS");
    const upper = slab.upToMinor === null ? null : parseNonNegative(slab.upToMinor, "slab_limit");
    if (upper !== null && upper <= previous) throw new Error("INVALID_TAX_SLABS");
    const width = upper === null ? remaining : (upper - previous < remaining ? upper - previous : remaining);
    tax += (width * BigInt(slab.rateBps)) / 10000n;
    remaining -= width;
    if (upper === null) lastWasOpen = true;
    else previous = upper;
    if (remaining === 0n) break;
  }
  if (remaining > 0n) throw new Error("TAX_SLABS_DO_NOT_COVER_INCOME");
  let rebate = 0n;
  if (input.rebate) {
    const limit = parseNonNegative(input.rebate.taxableIncomeLimitMinor, "rebate_limit");
    const maximum = parseNonNegative(input.rebate.maximumMinor, "rebate_maximum");
    if (taxable <= limit) rebate = tax < maximum ? tax : maximum;
  }
  const taxAfterRebate = tax - rebate;

  let surchargeBps = 0;
  if (input.surchargeTiers?.length) {
    for (const tier of input.surchargeTiers) {
      const above = parseNonNegative(tier.aboveMinor, "surcharge_above");
      if (taxable > above && tier.rateBps > surchargeBps) surchargeBps = tier.rateBps;
    }
  }
  const surcharge = (taxAfterRebate * BigInt(surchargeBps)) / 10000n;

  const cessBps = input.cessBps ?? 0;
  if (!Number.isInteger(cessBps) || cessBps < 0 || cessBps > 5000) throw new Error("INVALID_CESS_RATE");
  const cess = ((taxAfterRebate + surcharge) * BigInt(cessBps)) / 10000n;
  const totalTax = taxAfterRebate + surcharge + cess;
  return {
    grossIncomeMinor: gross.toString(),
    deductionsMinor: deductions.toString(),
    standardDeductionMinor: standardDeduction.toString(),
    taxableIncomeMinor: taxable.toString(),
    taxBeforeRebateMinor: tax.toString(),
    rebateMinor: rebate.toString(),
    taxAfterRebateMinor: taxAfterRebate.toString(),
    surchargeMinor: surcharge.toString(),
    cessMinor: cess.toString(),
    estimatedTaxMinor: totalTax.toString(),
    effectiveRateBps: gross > 0n ? Number((totalTax * 10000n) / gross) : 0,
    disclaimer: "Informational estimate only, not financial or statutory tax advice. Verify against official Income Tax Department rules for the applicable FY.",
  };
}

/** Calculate tax under a single config-driven regime (old or new). */
export function calculateRegimeTax(input: IndiaRegimeInput, config: TaxConfigPayload) {
  const hraExemption = config.deductionCaps.hraAllowed
    ? calculateHraExemptionMinor({
        basicSalaryMinor: input.basicSalaryMinor ?? "0",
        actualHraMinor: input.actualHraMinor ?? "0",
        rentPaidMinor: input.rentPaidMinor ?? "0",
        isMetro: Boolean(input.isMetro),
      })
    : 0n;

  const claimed80C = minBigInt(
    parseNonNegative(input.sec80CMinor ?? "0", "80c"),
    parseNonNegative(config.deductionCaps.sec80CMinor, "cap_80c"),
  );
  const claimed80D = minBigInt(
    parseNonNegative(input.sec80DMinor ?? "0", "80d"),
    parseNonNegative(config.deductionCaps.sec80DMinor, "cap_80d"),
  );
  const claimed80CCD1B = minBigInt(
    parseNonNegative(input.sec80CCD1BMinor ?? "0", "80ccd1b"),
    parseNonNegative(config.deductionCaps.sec80CCD1BMinor, "cap_80ccd1b"),
  );
  const claimedHomeLoan = minBigInt(
    parseNonNegative(input.homeLoanInterestMinor ?? "0", "home_loan"),
    parseNonNegative(config.deductionCaps.homeLoanInterestMinor, "cap_home_loan"),
  );
  const otherDeductions = config.deductionCaps.hraAllowed
    ? parseNonNegative(input.otherDeductionsMinor ?? "0", "other_deductions")
    : 0n;

  const totalDeductions = hraExemption + claimed80C + claimed80D + claimed80CCD1B + claimedHomeLoan + otherDeductions;

  const computed = calculateProgressiveTax({
    grossIncomeMinor: input.grossSalaryMinor,
    deductionsMinor: totalDeductions.toString(),
    standardDeductionMinor: config.standardDeductionMinor,
    slabs: config.slabs,
    rebate: config.rebate,
    surchargeTiers: config.surchargeTiers,
    cessBps: config.cessBps,
  });

  const cap80C = parseNonNegative(config.deductionCaps.sec80CMinor, "cap_80c");
  const remaining80CMinor = cap80C > claimed80C ? cap80C - claimed80C : 0n;

  return {
    ...computed,
    hraExemptionMinor: hraExemption.toString(),
    claimed80CMinor: claimed80C.toString(),
    claimed80DMinor: claimed80D.toString(),
    claimed80CCD1BMinor: claimed80CCD1B.toString(),
    claimedHomeLoanInterestMinor: claimedHomeLoan.toString(),
    remaining80CMinor: remaining80CMinor.toString(),
  };
}

/** Side-by-side Old vs New regime comparison (PRD FR-9.2, FR-9.4, 11.14). */
export function compareTaxRegimes(
  input: IndiaRegimeInput,
  oldConfig: TaxConfigPayload,
  newConfig: TaxConfigPayload,
) {
  const oldResult = calculateRegimeTax(input, oldConfig);
  const newResult = calculateRegimeTax(input, newConfig);

  const oldTax = BigInt(oldResult.estimatedTaxMinor);
  const newTax = BigInt(newResult.estimatedTaxMinor);
  const recommendedRegime = oldTax < newTax ? "old" : newTax < oldTax ? "new" : "tie";
  const savingsMinor = (oldTax > newTax ? oldTax - newTax : newTax - oldTax).toString();

  const suggestions: string[] = [];
  if (BigInt(oldResult.remaining80CMinor) > 0n) {
    suggestions.push(`You still have INR ${(Number(oldResult.remaining80CMinor) / 100).toLocaleString("en-IN")} unused Section 80C limit (ELSS, PPF, EPF, Life Insurance) under the Old Regime.`);
  }
  if (parseNonNegative(input.sec80CCD1BMinor ?? "0", "nps") < parseNonNegative(oldConfig.deductionCaps.sec80CCD1BMinor, "cap_nps")) {
    suggestions.push("Additional NPS contribution up to INR 50,000 is deductible under Section 80CCD(1B) in the Old Regime.");
  }

  return {
    recommendedRegime,
    savingsMinor,
    oldRegime: oldResult,
    newRegime: newResult,
    remaining80CMinor: oldResult.remaining80CMinor,
    suggestions,
    disclaimer: oldResult.disclaimer,
  };
}
