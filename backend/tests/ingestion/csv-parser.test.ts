import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBankStatementCsv } from "../../src/modules/ingestion/csv-parser.js";

test("parses common Indian bank CSV debit and credit columns", () => {
  const csv = "Date,Narration,Debit,Credit\n15/12/2026,UPI PAYMENT,250.50,\n16/12/2026,Salary,,50000.00";
  const parsed = parseBankStatementCsv(csv);
  assert.equal(parsed.rows.length, 2);
  assert.deepEqual(parsed.rows[0], {
    occurredAt: "2026-12-15T12:00:00.000Z", amountMinor: "25050", direction: "debit", description: "UPI PAYMENT", currency: "INR",
  });
  assert.equal(parsed.rows[1]?.amountMinor, "5000000");
  assert.equal(parsed.rows[1]?.direction, "credit");
});

test("supports quoted delimiters, semicolon CSV and currency symbols", () => {
  const csv = 'Transaction Date;Description;Amount;Type;Currency\n2026-12-15;"Cafe; lunch";₹1,250.75;DR;INR';
  const parsed = parseBankStatementCsv(csv);
  assert.equal(parsed.detectedDelimiter, ";");
  assert.equal(parsed.rows[0]?.description, "Cafe; lunch");
  assert.equal(parsed.rows[0]?.amountMinor, "125075");
  assert.equal(parsed.rows[0]?.direction, "debit");
});

test("rejects CSV without required transaction columns", () => {
  assert.throws(() => parseBankStatementCsv("Name,Value\na,b"), /CSV_REQUIRED_COLUMNS_MISSING/);
});

test("parses bank banner lines, multi-line quoted narrations, Feb 2025 dates, timestamps, and balance inference", () => {
  const csv = [
    "HDFC BANK STATEMENT",
    "Account Number: 1234567890",
    "Txn Date (DD-MMM-YYYY),Narration,Amount (INR),Closing Balance",
    '15-Feb-2025,"UPI/SWIGGY\nBANGALORE",450.00,19550.00',
    "16/02/2025 10:15:30,NEFT SALARY,+85000.00,104550.00",
    "17-Feb-2025,METRO RECHARGE,200.00,104350.00",
  ].join("\n");
  const parsed = parseBankStatementCsv(csv);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0]?.occurredAt, "2025-02-15T12:00:00.000Z");
  assert.equal(parsed.rows[0]?.description, "UPI/SWIGGY BANGALORE");
  assert.equal(parsed.rows[0]?.direction, "debit");
  assert.equal(parsed.rows[1]?.direction, "credit");
  assert.equal(parsed.rows[1]?.amountMinor, "8500000");
  assert.equal(parsed.rows[2]?.direction, "debit");
});

test("parses Kotak-style CSV with Sl No, two Dr/Cr columns, D/C polarity, and skips dated Opening/Closing balance rows", () => {
  const csv = [
    "Sl. No.,Transaction Date,Value Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance,Dr / Cr",
    "0,01-12-2026,01-12-2026,Opening Balance,,50000.00,Cr,50000.00,Cr",
    "1,05-12-2026,05-12-2026,UPI/ZOMATO,12345,450.00,DR,49550.00,Cr",
    "2,06-12-2026,06-12-2026,NEFT/CLIENT PAY,67890,25000.00,CR,74550.00,Cr",
    "3,31-12-2026,31-12-2026,Closing Balance,,74550.00,Cr,74550.00,Cr",
  ].join("\n");
  const parsed = parseBankStatementCsv(csv);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0]?.direction, "debit");
  assert.equal(parsed.rows[0]?.amountMinor, "45000");
  assert.equal(parsed.rows[1]?.direction, "credit");
  assert.equal(parsed.rows[1]?.amountMinor, "2500000");
});
