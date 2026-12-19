export interface HealthScoreComponent {
  key: "savings_rate" | "budget_adherence" | "emergency_fund" | "debt_load" | "spend_stability";
  label: string;
  score: number;
  maxScore: number;
  tip: string;
}

export interface HealthScoreResult {
  totalScore: number;
  grade: "excellent" | "good" | "fair" | "needs_attention";
  components: HealthScoreComponent[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Calculate transparent 0-100 Financial Health Score per PRD Section 11.11. */
export function calculateFinancialHealthScore(input: {
  monthlyIncomeMinor: bigint;
  monthlyExpenseMinor: bigint;
  budgetsTotal: number;
  budgetsWithinLimit: number;
  liquidBalanceMinor: bigint;
  avgMonthlyExpenseMinor: bigint;
  monthlyDebtAndCardDueMinor: bigint;
  last3MonthsExpensesMinor: [bigint, bigint, bigint];
}): HealthScoreResult {
  // 1. Savings rate (max 30): clamp(savings_rate / 0.20, 0, 1) * 30
  let savingsRate = 0;
  if (input.monthlyIncomeMinor > 0n) {
    const net = Number(input.monthlyIncomeMinor - input.monthlyExpenseMinor);
    savingsRate = net / Number(input.monthlyIncomeMinor);
  }
  const savingsScore = round1(clamp(savingsRate / 0.2, 0, 1) * 30);

  // 2. Budget adherence (max 25): (within / total) * 25, or 12 if no budgets
  const budgetScore = input.budgetsTotal > 0
    ? round1((clamp(input.budgetsWithinLimit / input.budgetsTotal, 0, 1)) * 25)
    : 12;

  // 3. Emergency fund (max 20): clamp(liquid / avg_monthly_expense / 6, 0, 1) * 20
  let efRatio = 0;
  if (input.avgMonthlyExpenseMinor > 0n && input.liquidBalanceMinor > 0n) {
    efRatio = Number(input.liquidBalanceMinor) / Number(input.avgMonthlyExpenseMinor) / 6;
  } else if (input.liquidBalanceMinor > 0n && input.avgMonthlyExpenseMinor === 0n) {
    efRatio = 1;
  }
  const emergencyScore = round1(clamp(efRatio, 0, 1) * 20);

  // 4. Debt load (max 15): debt/income <= 0.20 -> 15, >= 0.50 -> 0, linear between
  let debtScore = 15;
  if (input.monthlyDebtAndCardDueMinor > 0n) {
    if (input.monthlyIncomeMinor <= 0n) {
      debtScore = 0;
    } else {
      const debtRatio = Number(input.monthlyDebtAndCardDueMinor) / Number(input.monthlyIncomeMinor);
      if (debtRatio <= 0.2) debtScore = 15;
      else if (debtRatio >= 0.5) debtScore = 0;
      else debtScore = round1(((0.5 - debtRatio) / 0.3) * 15);
    }
  }

  // 5. Spend stability (max 10): clamp(1 - CV(last 3 months expense), 0, 1) * 10
  const vals = input.last3MonthsExpensesMinor.map((v) => Number(v > 0n ? v : 0n));
  const mean = vals.reduce((s, v) => s + v, 0) / 3;
  let stabilityScore = 10;
  if (mean > 0) {
    const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / 3;
    const cv = Math.sqrt(variance) / mean;
    stabilityScore = round1(clamp(1 - cv, 0, 1) * 10);
  }

  const totalScore = Math.round(savingsScore + budgetScore + emergencyScore + debtScore + stabilityScore);
  const grade = totalScore >= 80
    ? "excellent"
    : totalScore >= 60
      ? "good"
      : totalScore >= 40
        ? "fair"
        : "needs_attention";

  return {
    totalScore,
    grade,
    components: [
      {
        key: "savings_rate",
        label: "Savings Rate",
        score: savingsScore,
        maxScore: 30,
        tip: savingsScore >= 24 ? "Strong monthly savings rate (>= 16%)." : "Aim to save at least 20% of monthly income.",
      },
      {
        key: "budget_adherence",
        label: "Budget Adherence",
        score: budgetScore,
        maxScore: 25,
        tip: input.budgetsTotal === 0
          ? "Set monthly category budgets to unlock full adherence tracking."
          : budgetScore >= 20
            ? "Most budgets are within limits."
            : "Review categories exceeding their monthly budget.",
      },
      {
        key: "emergency_fund",
        label: "Emergency Fund",
        score: emergencyScore,
        maxScore: 20,
        tip: emergencyScore >= 18 ? "Healthy 5-6+ months liquid runway." : "Build liquid savings toward 6 months of essential expenses.",
      },
      {
        key: "debt_load",
        label: "Debt Load",
        score: debtScore,
        maxScore: 15,
        tip: debtScore >= 12 ? "Debt obligations are comfortably within 20% of income." : "Keep total EMIs and card dues below 20-30% of income.",
      },
      {
        key: "spend_stability",
        label: "Spend Stability",
        score: stabilityScore,
        maxScore: 10,
        tip: stabilityScore >= 7 ? "Month-to-month expenses are consistent." : "Large monthly spending swings reduce predictability.",
      },
    ],
  };
}

export function calculateSavingsRatePercent(incomeMinor: bigint, expenseMinor: bigint): number | null {
  if (incomeMinor <= 0n) return null;
  return Number(((incomeMinor - expenseMinor) * 10000n) / incomeMinor) / 100;
}

export function groupTopCategoriesWithOthers<T extends { categoryId: string; categoryName: string; expenseMinor: bigint; count: number }>(
  items: T[],
  maxCategories = 8,
) {
  const sorted = [...items].sort((a, b) => (a.expenseMinor > b.expenseMinor ? -1 : a.expenseMinor < b.expenseMinor ? 1 : 0));
  const totalMinor = sorted.reduce((sum, item) => sum + item.expenseMinor, 0n);
  const top = sorted.slice(0, maxCategories);
  const rest = sorted.slice(maxCategories);

  const result = top.map((item) => ({
    categoryId: item.categoryId as string | null,
    categoryName: item.categoryName,
    expenseMinor: item.expenseMinor.toString(),
    transactionCount: item.count,
    sharePercent: totalMinor > 0n ? Number((item.expenseMinor * 10000n) / totalMinor) / 100 : 0,
  }));

  if (rest.length > 0) {
    const othersMinor = rest.reduce((sum, item) => sum + item.expenseMinor, 0n);
    const othersCount = rest.reduce((sum, item) => sum + item.count, 0);
    result.push({
      categoryId: null,
      categoryName: "Others",
      expenseMinor: othersMinor.toString(),
      transactionCount: othersCount,
      sharePercent: totalMinor > 0n ? Number((othersMinor * 10000n) / totalMinor) / 100 : 0,
    });
  }

  return { totalExpenseMinor: totalMinor.toString(), categories: result };
}

export function csvEscapeCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Mitigate spreadsheet formula injection (CSV/Excel).
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}
