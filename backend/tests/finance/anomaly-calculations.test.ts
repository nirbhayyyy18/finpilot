import test from "node:test";
import assert from "node:assert/strict";
import { detectAnomalyCandidates } from "../../src/modules/insights/anomaly-calculations.js";

test("detectAnomalyCandidates flags spike via MAD z-score, duplicate <24h, new merchant, and price hike", () => {
  const now = new Date("2026-12-18T10:00:00.000Z");
  const cat = "cat-food";
  const baseTxns = [
    { id: "1", categoryId: cat, amountMinor: 20000n, occurredAt: new Date("2026-11-01T10:00:00Z"), merchantName: "Swiggy", rawDescription: "Swiggy", currency: "INR" },
    { id: "2", categoryId: cat, amountMinor: 22000n, occurredAt: new Date("2026-11-05T10:00:00Z"), merchantName: "Swiggy", rawDescription: "Swiggy", currency: "INR" },
    { id: "3", categoryId: cat, amountMinor: 21000n, occurredAt: new Date("2026-11-10T10:00:00Z"), merchantName: "Swiggy", rawDescription: "Swiggy", currency: "INR" },
    { id: "4", categoryId: cat, amountMinor: 19000n, occurredAt: new Date("2026-11-15T10:00:00Z"), merchantName: "Swiggy", rawDescription: "Swiggy", currency: "INR" },
    { id: "5", categoryId: cat, amountMinor: 250000n, occurredAt: new Date("2026-12-10T10:00:00Z"), merchantName: "Swiggy", rawDescription: "Swiggy Party", currency: "INR" }, // spike
    { id: "6", categoryId: "cat-shop", amountMinor: 35000n, occurredAt: new Date("2026-12-17T08:00:00Z"), merchantName: "Cafe", rawDescription: "Cafe", currency: "INR" },
    { id: "7", categoryId: "cat-shop", amountMinor: 35000n, occurredAt: new Date("2026-12-17T12:00:00Z"), merchantName: "Cafe", rawDescription: "Cafe", currency: "INR" }, // duplicate <24h
    { id: "8", categoryId: "cat-elec", amountMinor: 350000n, occurredAt: new Date("2026-12-16T10:00:00Z"), merchantName: "Croma New", rawDescription: "Croma", currency: "INR" }, // new merchant > 2000 INR & >3x median
    { id: "9", categoryId: "cat-sub", amountMinor: 79900n, occurredAt: new Date("2026-12-15T10:00:00Z"), merchantName: "Netflix", rawDescription: "Netflix", currency: "INR" }, // price hike
  ];

  const found = detectAnomalyCandidates({
    transactions: baseTxns,
    existingAnomalyTxnIds: new Set(),
    recurringSeries: [{ merchantName: "Netflix", avgAmountMinor: 64900n, kind: "subscription", status: "confirmed" }],
    recentWindowStart: new Date(now.getTime() - 30 * 86_400_000),
    maxWeeklyAlerts: 5,
  });

  const types = new Set(found.map((f) => f.type));
  assert.ok(types.has("spike"));
  assert.ok(types.has("duplicate"));
  assert.ok(types.has("new_merchant"));
  assert.ok(types.has("price_hike"));
});

test("detectAnomalyCandidates enforces weekly throttle of max 5 alerts", () => {
  const txns = Array.from({ length: 8 }, (_, idx) => ({
    id: `t-${idx}`,
    categoryId: "c1",
    amountMinor: idx < 5 ? 20000n : 500000n,
    occurredAt: new Date(Date.UTC(2026, 11, 10 + idx)),
    merchantName: `M-${idx}`,
    rawDescription: `M-${idx}`,
    currency: "INR",
  }));

  const found = detectAnomalyCandidates({
    transactions: txns,
    existingAnomalyTxnIds: new Set(),
    recentAlertsCount7d: 4,
    maxWeeklyAlerts: 5,
  });
  assert.equal(found.length, 1);
});
