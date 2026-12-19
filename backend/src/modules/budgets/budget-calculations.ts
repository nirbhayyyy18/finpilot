/** Return the canonical start date of the immediately preceding budget period. */
export function getPreviousPeriodStart(period: string, startDate: string): string {
  const date = new Date(`${startDate}T00:00:00.000Z`);
  if (period === "weekly") date.setUTCDate(date.getUTCDate() - 7);
  else if (period === "monthly") date.setUTCMonth(date.getUTCMonth() - 1);
  else if (period === "yearly") date.setUTCFullYear(date.getUTCFullYear() - 1);
  else throw new Error("Unsupported budget period.");
  return date.toISOString().slice(0, 10);
}

/** Calculate the effective budget without allowing overspending to carry forward. */
export function calculateBudgetAmounts(
  baseLimitMinor: bigint,
  spentMinor: bigint,
  rolloverMinor: bigint,
) {
  if (baseLimitMinor <= 0n || spentMinor < 0n || rolloverMinor < 0n) {
    throw new Error("Budget amounts must be non-negative and the base limit must be positive.");
  }
  const effectiveLimitMinor = baseLimitMinor + rolloverMinor;
  const remainingMinor = effectiveLimitMinor > spentMinor ? effectiveLimitMinor - spentMinor : 0n;
  const exceededMinor = spentMinor > effectiveLimitMinor ? spentMinor - effectiveLimitMinor : 0n;
  const percentageUsed = Number((spentMinor * 10000n) / effectiveLimitMinor) / 100;
  return { effectiveLimitMinor, remainingMinor, exceededMinor, percentageUsed, isExceeded: spentMinor > effectiveLimitMinor };
}

/** Calculate ideal pace today and projected end-of-period spend using integer math (PRD 11.8). */
export function calculateBudgetPaceAndProjection(input: {
  effectiveLimitMinor: bigint;
  spentMinor: bigint;
  periodStart: Date;
  periodEnd: Date;
  now?: Date;
  upcomingRecurringMinor?: bigint;
  recurringPaidMinor?: bigint;
}) {
  const now = input.now ?? new Date();
  const totalDays = Math.max(1, Math.round((input.periodEnd.getTime() - input.periodStart.getTime()) / 86_400_000));
  const rawElapsed = Math.floor((now.getTime() - input.periodStart.getTime()) / 86_400_000) + 1;
  const elapsedDays = Math.max(0, Math.min(totalDays, rawElapsed));
  const remainingDays = Math.max(0, totalDays - elapsedDays);

  const idealTodayMinor = (input.effectiveLimitMinor * BigInt(elapsedDays)) / BigInt(totalDays);

  const recurringPaid = input.recurringPaidMinor ?? 0n;
  const upcomingRecurring = input.upcomingRecurringMinor ?? 0n;
  const variableSpent = input.spentMinor > recurringPaid ? input.spentMinor - recurringPaid : 0n;
  const projectedVariableRemaining = elapsedDays > 0
    ? (variableSpent * BigInt(remainingDays)) / BigInt(elapsedDays)
    : 0n;
  const projectedMinor = elapsedDays >= totalDays
    ? input.spentMinor
    : input.spentMinor + projectedVariableRemaining + upcomingRecurring;

  return {
    totalDays,
    elapsedDays,
    remainingDays,
    idealTodayMinor,
    projectedMinor,
    isOverPace: input.spentMinor > idealTodayMinor,
  };
}

/** Suggest a budget limit from trailing monthly spend: median of available months + 10% buffer (AI-5.4). */
export function suggestBudgetLimitMinor(monthlyTotalsMinor: bigint[]): bigint {
  const nonNegative = monthlyTotalsMinor.filter((value) => value >= 0n).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (nonNegative.length === 0) return 0n;
  const mid = Math.floor(nonNegative.length / 2);
  const median = nonNegative.length % 2 === 1
    ? nonNegative[mid]!
    : (nonNegative[mid - 1]! + nonNegative[mid]!) / 2n;
  if (median === 0n) return 0n;
  // Add 10% buffer and round up to nearest 100 minor units (₹1) for clean limits.
  const buffered = (median * 110n + 99n) / 100n;
  return ((buffered + 99n) / 100n) * 100n;
}
