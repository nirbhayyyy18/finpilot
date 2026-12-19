/** All monetary inputs and outputs use the smallest currency unit (e.g. paise). */
export function calculateEmiMinor(principalMinor: bigint, annualRateBps: number, tenureMonths: number): bigint {
  if (principalMinor <= 0n) throw new RangeError("Principal must be positive.");
  if (!Number.isInteger(annualRateBps) || annualRateBps < 0 || annualRateBps > 100000) throw new RangeError("Annual rate must be between 0 and 1000 percent in basis points.");
  if (!Number.isInteger(tenureMonths) || tenureMonths <= 0 || tenureMonths > 600) throw new RangeError("Tenure must be between 1 and 600 months.");
  if (principalMinor > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Principal exceeds the supported calculation range.");

  const principal = Number(principalMinor);
  const monthlyRate = annualRateBps / 10000 / 12;
  if (monthlyRate === 0) return BigInt(Math.ceil(principal / tenureMonths));
  const factor = Math.pow(1 + monthlyRate, tenureMonths);
  const emi = principal * monthlyRate * factor / (factor - 1);
  if (!Number.isFinite(emi) || emi <= 0) throw new RangeError("Unable to calculate EMI for the supplied values.");
  return BigInt(Math.ceil(emi));
}

export function calculateTotalInterestMinor(emiMinor: bigint, tenureMonths: number, principalMinor: bigint): bigint {
  if (emiMinor <= 0n || principalMinor <= 0n || !Number.isInteger(tenureMonths) || tenureMonths <= 0) throw new RangeError("Invalid loan repayment inputs.");
  const totalPaid = emiMinor * BigInt(tenureMonths);
  return totalPaid > principalMinor ? totalPaid - principalMinor : 0n;
}

export function medianBigInt(values: bigint[]): bigint | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2n;
}
