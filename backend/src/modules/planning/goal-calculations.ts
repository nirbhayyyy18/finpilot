export type GoalPaceStatus = "completed" | "on_track" | "behind" | "no_contributions";

export interface GoalProjection {
  remainingMinor: bigint;
  progressPercent: number;
  monthsLeft: number | null;
  requiredMonthlyMinor: bigint | null;
  avgMonthlyContributionMinor: bigint;
  projectedMonthsToTarget: number | null;
  projectedCompletionDate: string | null;
  paceStatus: GoalPaceStatus;
  behindByMonthlyMinor: bigint;
}

export interface GoalSimulationPoint {
  monthIndex: number;
  month: string;
  projectedSavedMinor: string;
}

export function countGoalMonthsLeft(deadlineIso: string | null, now = new Date()): number | null {
  if (!deadlineIso) return null;
  const deadline = new Date(`${deadlineIso}T00:00:00.000Z`);
  if (Number.isNaN(deadline.getTime())) return null;
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (deadline.getTime() <= todayUtc) return 1;
  const months =
    (deadline.getUTCFullYear() - now.getUTCFullYear()) * 12
    + (deadline.getUTCMonth() - now.getUTCMonth())
    + (deadline.getUTCDate() > now.getUTCDate() ? 1 : 0);
  return Math.max(1, months);
}

export function addUtcMonthsIso(now: Date, monthsToAdd: number): string {
  const result = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsToAdd, now.getUTCDate()));
  return result.toISOString().slice(0, 10);
}

/** Compute deterministic goal projection metrics using integer paise math (PRD 11.9). */
export function calculateGoalProjection(input: {
  targetMinor: bigint;
  savedMinor: bigint;
  deadline: string | null;
  recent3MonthsContributionTotalMinor: bigint;
  now?: Date;
}): GoalProjection {
  if (input.targetMinor <= 0n || input.savedMinor < 0n || input.recent3MonthsContributionTotalMinor < 0n) {
    throw new Error("INVALID_GOAL_AMOUNTS");
  }
  const now = input.now ?? new Date();
  const remainingMinor = input.targetMinor > input.savedMinor ? input.targetMinor - input.savedMinor : 0n;
  const progressPercent = Math.min(100, Number((input.savedMinor * 10000n) / input.targetMinor) / 100);
  const avgMonthlyContributionMinor = input.recent3MonthsContributionTotalMinor / 3n;
  const monthsLeft = countGoalMonthsLeft(input.deadline, now);

  if (remainingMinor === 0n) {
    return {
      remainingMinor: 0n,
      progressPercent: 100,
      monthsLeft,
      requiredMonthlyMinor: 0n,
      avgMonthlyContributionMinor,
      projectedMonthsToTarget: 0,
      projectedCompletionDate: now.toISOString().slice(0, 10),
      paceStatus: "completed",
      behindByMonthlyMinor: 0n,
    };
  }

  const requiredMonthlyMinor = monthsLeft !== null
    ? (remainingMinor + BigInt(monthsLeft) - 1n) / BigInt(monthsLeft)
    : null;

  const projectedMonthsToTarget = avgMonthlyContributionMinor > 0n
    ? Number((remainingMinor + avgMonthlyContributionMinor - 1n) / avgMonthlyContributionMinor)
    : null;
  const projectedCompletionDate = projectedMonthsToTarget !== null
    ? addUtcMonthsIso(now, Math.min(projectedMonthsToTarget, 600))
    : null;

  let paceStatus: GoalPaceStatus;
  let behindByMonthlyMinor = 0n;

  if (requiredMonthlyMinor !== null) {
    if (avgMonthlyContributionMinor >= requiredMonthlyMinor) {
      paceStatus = "on_track";
    } else {
      paceStatus = avgMonthlyContributionMinor === 0n ? "no_contributions" : "behind";
      behindByMonthlyMinor = requiredMonthlyMinor - avgMonthlyContributionMinor;
    }
  } else {
    paceStatus = avgMonthlyContributionMinor > 0n ? "on_track" : "no_contributions";
  }

  return {
    remainingMinor,
    progressPercent,
    monthsLeft,
    requiredMonthlyMinor,
    avgMonthlyContributionMinor,
    projectedMonthsToTarget,
    projectedCompletionDate,
    paceStatus,
    behindByMonthlyMinor,
  };
}

/** Simulate goal completion given a hypothetical monthly saving amount (PRD FR-4.7). */
export function simulateGoalPlan(input: {
  targetMinor: bigint;
  savedMinor: bigint;
  deadline: string | null;
  monthlySavingMinor: bigint;
  now?: Date;
}) {
  if (input.targetMinor <= 0n || input.savedMinor < 0n || input.monthlySavingMinor <= 0n) {
    throw new Error("INVALID_SIMULATION_INPUT");
  }
  const now = input.now ?? new Date();
  const remainingMinor = input.targetMinor > input.savedMinor ? input.targetMinor - input.savedMinor : 0n;
  const monthsToTarget = remainingMinor === 0n
    ? 0
    : Number((remainingMinor + input.monthlySavingMinor - 1n) / input.monthlySavingMinor);
  const projectedCompletionDate = addUtcMonthsIso(now, Math.min(monthsToTarget, 600));
  const monthsLeft = countGoalMonthsLeft(input.deadline, now);
  const willMeetDeadline = input.deadline === null
    ? true
    : projectedCompletionDate <= input.deadline;

  const trajectory: GoalSimulationPoint[] = [];
  const horizon = Math.min(Math.max(monthsToTarget, 1), 36);
  let running = input.savedMinor;
  for (let i = 0; i <= horizon; i += 1) {
    const pointDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    trajectory.push({
      monthIndex: i,
      month: pointDate.toISOString().slice(0, 7),
      projectedSavedMinor: (running > input.targetMinor ? input.targetMinor : running).toString(),
    });
    if (running >= input.targetMinor) break;
    running += input.monthlySavingMinor;
  }

  return {
    targetMinor: input.targetMinor.toString(),
    savedMinor: input.savedMinor.toString(),
    remainingMinor: remainingMinor.toString(),
    monthlySavingMinor: input.monthlySavingMinor.toString(),
    monthsToTarget,
    projectedCompletionDate,
    deadline: input.deadline,
    monthsLeft,
    willMeetDeadline,
    trajectory,
  };
}

export const GOAL_MILESTONES = [25, 50, 75, 100] as const;

export function getTriggeredGoalMilestones(savedMinor: bigint, targetMinor: bigint): number[] {
  if (targetMinor <= 0n || savedMinor <= 0n) return [];
  const pct = Number((savedMinor * 10000n) / targetMinor) / 100;
  return GOAL_MILESTONES.filter((m) => pct >= m);
}
