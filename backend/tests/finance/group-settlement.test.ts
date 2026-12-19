import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateGroupSettlement, computeExpenseShares } from "../../src/modules/groups/group-settlement.js";

test("suggests minimal transfers from unsettled group expense shares", () => {
  const result = calculateGroupSettlement([
    { paidBy: "alice", shares: [{ userId: "alice", shareMinor: "100", settledAt: null }, { userId: "bob", shareMinor: "200", settledAt: null }] },
    { paidBy: "bob", shares: [{ userId: "alice", shareMinor: "100", settledAt: null }, { userId: "bob", shareMinor: "100", settledAt: null }] },
  ]);
  assert.deepEqual(result.transfers, [{ fromUserId: "bob", toUserId: "alice", amountMinor: "100" }]);
});

test("excludes settled shares from outstanding balances", () => {
  const result = calculateGroupSettlement([{ paidBy: "alice", shares: [{ userId: "bob", shareMinor: "500", settledAt: new Date() }] }]);
  assert.deepEqual(result.transfers, []);
  assert.deepEqual(result.balances, []);
});

test("computeExpenseShares splits equal & percent deterministically with remainder to payer first", () => {
  const eqShares = computeExpenseShares({
    amountMinor: 1000n,
    paidBy: "u2",
    mode: "equal",
    participants: [{ userId: "u1" }, { userId: "u2" }, { userId: "u3" }],
  });
  const totalEq = eqShares.reduce((s, x) => s + x.shareMinor, 0n);
  assert.equal(totalEq, 1000n);
  assert.equal(eqShares.find((x) => x.userId === "u2")?.shareMinor, 334n);

  const pctShares = computeExpenseShares({
    amountMinor: 1000n,
    paidBy: "u1",
    mode: "percent",
    participants: [{ userId: "u1", percentBps: 7000 }, { userId: "u2", percentBps: 3000 }],
  });
  assert.equal(pctShares.find((x) => x.userId === "u1")?.shareMinor, 700n);
  assert.equal(pctShares.find((x) => x.userId === "u2")?.shareMinor, 300n);
});
