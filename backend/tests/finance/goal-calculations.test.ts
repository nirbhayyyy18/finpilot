import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateGoalProjection,
  getTriggeredGoalMilestones,
  simulateGoalPlan,
} from "../../src/modules/planning/goal-calculations.js";

test("calculateGoalProjection marks goal on_track when avg contribution meets required monthly", () => {
  const result = calculateGoalProjection({
    targetMinor: 1200000n,
    savedMinor: 600000n,
    deadline: "2027-06-18",
    recent3MonthsContributionTotalMinor: 300000n, // avg 100000/month
    now: new Date("2026-12-18T00:00:00.000Z"),
  });
  assert.equal(result.remainingMinor, 600000n);
  assert.equal(result.progressPercent, 50);
  assert.equal(result.monthsLeft, 6);
  assert.equal(result.requiredMonthlyMinor, 100000n);
  assert.equal(result.paceStatus, "on_track");
  assert.equal(result.behindByMonthlyMinor, 0n);
});

test("calculateGoalProjection marks goal behind with monthly gap when contributions lag", () => {
  const result = calculateGoalProjection({
    targetMinor: 1200000n,
    savedMinor: 0n,
    deadline: "2027-06-18",
    recent3MonthsContributionTotalMinor: 150000n, // avg 50000/month vs 200000 required
    now: new Date("2026-12-18T00:00:00.000Z"),
  });
  assert.equal(result.paceStatus, "behind");
  assert.equal(result.requiredMonthlyMinor, 200000n);
  assert.equal(result.behindByMonthlyMinor, 150000n);
});

test("simulateGoalPlan computes monthsToTarget, completion date, and trajectory", () => {
  const sim = simulateGoalPlan({
    targetMinor: 500000n,
    savedMinor: 100000n,
    deadline: "2027-06-18",
    monthlySavingMinor: 100000n,
    now: new Date("2026-12-18T00:00:00.000Z"),
  });
  assert.equal(sim.monthsToTarget, 4);
  assert.equal(sim.projectedCompletionDate, "2027-04-18");
  assert.equal(sim.willMeetDeadline, true);
  assert.equal(sim.trajectory.length, 5);
  assert.equal(sim.trajectory[4]?.projectedSavedMinor, "500000");
});

test("getTriggeredGoalMilestones triggers 25/50/75/100 thresholds accurately", () => {
  assert.deepEqual(getTriggeredGoalMilestones(2499n, 10000n), []);
  assert.deepEqual(getTriggeredGoalMilestones(5000n, 10000n), [25, 50]);
  assert.deepEqual(getTriggeredGoalMilestones(12000n, 10000n), [25, 50, 75, 100]);
});
