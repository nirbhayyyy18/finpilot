import assert from "node:assert/strict";
import { test } from "node:test";
import { detectRecurringCandidates, type RecurringTransaction } from "../../src/modules/planning/recurring-detection.service.js";

function txn(overrides: Partial<RecurringTransaction> & Pick<RecurringTransaction, "id" | "occurredAt">): RecurringTransaction {
  return {
    merchantName: "Netflix",
    rawDescription: "NETFLIX MONTHLY SUBSCRIPTION",
    categoryId: "11111111-1111-4111-8111-111111111111",
    amountMinor: 64900n,
    direction: "debit",
    currency: "INR",
    ...overrides,
  };
}

test("detects a stable monthly subscription and predicts its next date", () => {
  const result = detectRecurringCandidates([
    txn({ id: "1", occurredAt: new Date("2026-01-05T10:00:00Z") }),
    txn({ id: "2", occurredAt: new Date("2026-02-04T10:00:00Z") }),
    txn({ id: "3", occurredAt: new Date("2026-03-06T10:00:00Z") }),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0]!.kind, "subscription");
  assert.equal(result[0]!.intervalDays, 30);
  assert.equal(result[0]!.nextExpected, "2026-04-05");
  assert.equal(result[0]!.sampleCount, 3);
});

test("normalizes UPI references so one merchant is grouped together", () => {
  const result = detectRecurringCandidates([
    txn({ id: "1", merchantName: null, rawDescription: "UPI NETFLIX REF 123456789012", occurredAt: new Date("2026-01-05T10:00:00Z") }),
    txn({ id: "2", merchantName: null, rawDescription: "UPI NETFLIX REF 223456789012", occurredAt: new Date("2026-02-04T10:00:00Z") }),
    txn({ id: "3", merchantName: null, rawDescription: "UPI NETFLIX REF 323456789012", occurredAt: new Date("2026-03-06T10:00:00Z") }),
  ]);
  assert.equal(result.length, 1);
});

test("detects recurring salary credits separately from debits", () => {
  const result = detectRecurringCandidates([
    txn({ id: "1", merchantName: "ACME SALARY", direction: "credit", occurredAt: new Date("2026-01-01T10:00:00Z"), amountMinor: 5000000n }),
    txn({ id: "2", merchantName: "ACME SALARY", direction: "credit", occurredAt: new Date("2026-02-01T10:00:00Z"), amountMinor: 5000000n }),
    txn({ id: "3", merchantName: "ACME SALARY", direction: "credit", occurredAt: new Date("2026-03-04T10:00:00Z"), amountMinor: 5000000n }),
  ]);
  assert.equal(result.length, 1);
  assert.equal(result[0]!.kind, "salary");
});

test("does not detect irregular merchant spending", () => {
  const result = detectRecurringCandidates([
    txn({ id: "1", occurredAt: new Date("2026-01-01T10:00:00Z") }),
    txn({ id: "2", occurredAt: new Date("2026-01-17T10:00:00Z") }),
    txn({ id: "3", occurredAt: new Date("2026-03-10T10:00:00Z") }),
  ]);
  assert.equal(result.length, 0);
});

test("does not count same-day duplicate rows as separate recurrence cycles", () => {
  const result = detectRecurringCandidates([
    txn({ id: "1", occurredAt: new Date("2026-01-05T08:00:00Z") }),
    txn({ id: "2", occurredAt: new Date("2026-01-05T10:00:00Z") }),
    txn({ id: "3", occurredAt: new Date("2026-02-04T10:00:00Z") }),
  ]);
  assert.equal(result.length, 0);
});

test("keeps currencies and debit/credit directions in separate groups", () => {
  const result = detectRecurringCandidates([
    txn({ id: "1", occurredAt: new Date("2026-01-05T10:00:00Z") }),
    txn({ id: "2", occurredAt: new Date("2026-02-04T10:00:00Z") }),
    txn({ id: "3", occurredAt: new Date("2026-03-06T10:00:00Z") }),
    txn({ id: "4", currency: "USD", occurredAt: new Date("2026-01-05T10:00:00Z") }),
    txn({ id: "5", currency: "USD", occurredAt: new Date("2026-02-04T10:00:00Z") }),
    txn({ id: "6", currency: "USD", occurredAt: new Date("2026-03-06T10:00:00Z") }),
  ]);
  assert.equal(result.length, 2);
});
