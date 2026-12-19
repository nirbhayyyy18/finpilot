import test from "node:test";
import assert from "node:assert/strict";
import { parseBankSmsText, parsePdfStatementText, parseUpiStatementText, extractPdfText } from "../../src/modules/ingestion/text-parser.js";

test("parses UPI payment and receipt lines into INR minor units", () => {
  const rows = parseUpiStatementText([
    "Paid ₹250.50 to Coffee Shop on 12/12/2026",
    "Received INR 1,200 from Rahul on 13/12/2026",
  ].join("\n"));
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.amountMinor, "25050");
  assert.equal(rows[0]?.direction, "debit");
  assert.equal(rows[1]?.amountMinor, "120000");
  assert.equal(rows[1]?.direction, "credit");
});

test("parses bank SMS debit and credit messages", () => {
  const rows = parseBankSmsText([
    "Your A/c XXXX debited for Rs. 499.00 on 12/12/2026 at STORE.",
    "INR 2,000.00 credited to your account on 13/12/2026 from EMPLOYER.",
  ].join("\n"));
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.direction, "debit");
  assert.equal(rows[0]?.amountMinor, "49900");
  assert.equal(rows[1]?.direction, "credit");
  assert.equal(rows[1]?.amountMinor, "200000");
});

test("extracts text from a simple text-based PDF and parses its transaction row", async () => {
  const content = "BT (12/12/2026 UPI transfer 250.00 DR) Tj ET";
  const pdf = Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n%%EOF`, "latin1");
  const text = await extractPdfText(pdf);
  const rows = parsePdfStatementText(text);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.amountMinor, "25000");
  assert.equal(rows[0]?.direction, "debit");
});

test("rejects scanned or unsupported PDFs instead of silently importing empty data", async () => {
  const pdf = Buffer.from("%PDF-1.4\n%%EOF", "latin1");
  await assert.rejects(() => extractPdfText(pdf), /PDF_TEXT_NOT_EXTRACTABLE/);
});

test("parses multi-column Indian bank PDF tables with Feb 2025 dates and running balance inference", () => {
  const text = [
    "Date        Narration                  Withdrawal    Deposit    Balance",
    "Opening Balance                                                  20,000.00",
    "15-Feb-2025 UPI/ZOMATO ORDER           450.00        0.00       19,550.00",
    "16 Feb 2025 IMPS SALARY CREDIT         0.00          50,000.00  69,550.00",
    "18/02/2025  AMAZON PAY INDIA           1,200.00                 68,350.00",
  ].join("\n");
  const rows = parsePdfStatementText(text);
  assert.equal(rows.length, 3);
  assert.equal(rows[0]?.occurredAt, "2025-02-15T12:00:00.000Z");
  assert.equal(rows[0]?.direction, "debit");
  assert.equal(rows[0]?.amountMinor, "45000");
  assert.equal(rows[1]?.direction, "credit");
  assert.equal(rows[1]?.amountMinor, "5000000");
  assert.equal(rows[2]?.direction, "debit");
  assert.equal(rows[2]?.amountMinor, "120000");
});

test("extracts and parses all rows from reverse-chronological IDFC-style PDF stream with wrapped narrations", async () => {
  const { deflateSync } = await import("node:zlib");
  const lines = [
    "Transaction Date  Value Date  Particulars  Debit  Credit  Balance",
    "11 Dec 2026  11 Dec 2026  UPI/SAMRAT UPI-300047687043  20,000.00  45,000.00",
    "09 Dec 2026  09 Dec 2026  ATM WDL MUMBAI  5,000.00  65,000.00",
    "06 Dec 2026  06 Dec 2026  SWIGGY ORDER  450.50  70,000.00",
    "04 Dec 2026  04 Dec 2026  IMPS TRANSFER TO FRIEND  2,500.00  70,450.50",
    "02 Dec 2026  02 Dec 2026  NEFT IDFB6336M2035668 DHANUSH  10,000.00  72,950.50",
    "01 Dec 2026  01 Dec 2026  INTEREST CREDIT  500.00  62,950.50",
  ];
  const ops = ["BT", "/F1 10 Tf"];
  lines.forEach((l, idx) => {
    ops.push(`1 0 0 1 40 ${740 - idx * 20} Tm (${l}) Tj`);
  });
  ops.push("ET");
  const compressed = deflateSync(Buffer.from(ops.join("\n"), "latin1"));
  const header = "%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length " + compressed.length + " >>\nstream\n";
  const footer = "\nendstream\nendobj\n%%EOF";
  const pdf = Buffer.concat([Buffer.from(header, "latin1"), compressed, Buffer.from(footer, "latin1")]);
  const text = await extractPdfText(pdf);
  const rows = parsePdfStatementText(text);
  assert.equal(rows.length, 6);
  assert.equal(rows[0]?.direction, "debit");
  assert.equal(rows[0]?.amountMinor, "2000000");
  assert.equal(rows[1]?.direction, "debit");
  assert.equal(rows[1]?.amountMinor, "500000");
  assert.equal(rows[4]?.direction, "credit");
  assert.equal(rows[4]?.amountMinor, "1000000");
  assert.equal(rows[5]?.direction, "credit");
  assert.equal(rows[5]?.amountMinor, "50000");
});
