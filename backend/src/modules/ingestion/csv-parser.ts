export interface CsvStatementRow {
  occurredAt: string;
  amountMinor: string;
  direction: "debit" | "credit";
  description: string;
  merchantName?: string;
  currency: string;
}

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9,
  nov: 10, november: 10, dec: 11, december: 11,
};

/** Splits CSV into logical records while keeping newlines inside quoted cells intact. */
function splitCsvRecords(csv: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < csv.length; i += 1) {
    const ch = csv[i]!;
    if (ch === '"') {
      if (quoted && csv[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (ch === delimiter && !quoted) {
      row.push(cell.trim());
      cell = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && csv[i + 1] === "\n") i += 1;
      row.push(cell.replace(/\s+/g, " ").trim());
      cell = "";
      if (row.some((c) => c.length > 0)) records.push(row);
      row = [];
    } else {
      cell += ch === "\r" || ch === "\n" ? " " : ch;
    }
  }
  if (quoted) throw new Error("CSV_UNCLOSED_QUOTE");
  row.push(cell.replace(/\s+/g, " ").trim());
  if (row.some((c) => c.length > 0)) records.push(row);
  return records;
}

function detectDelimiter(sampleLine: string): string {
  const countOutsideQuotes = (del: string): number => {
    let count = 0;
    let quoted = false;
    for (let i = 0; i < sampleLine.length; i += 1) {
      const ch = sampleLine[i]!;
      if (ch === '"') quoted = !quoted;
      else if (ch === del && !quoted) count += 1;
    }
    return count;
  };
  return [",", ";", "\t"].sort((a, b) => countOutsideQuotes(b) - countOutsideQuotes(a))[0]!;
}

function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]/g, "");
}

function headerIndex(headers: string[], aliases: string[], excludeCombined = false): number {
  const isAllowed = (h: string) =>
    !excludeCombined || (!h.includes("debitcredit") && !h.includes("creditdebit") && h !== "drcr" && h !== "crdr");
  const exact = headers.findIndex((h) => isAllowed(h) && aliases.includes(h));
  if (exact >= 0) return exact;
  return headers.findIndex((h) => isAllowed(h) && aliases.some((a) => a.length >= 4 && h.includes(a)));
}

export function parseFlexibleStatementDate(value: string): string | null {
  const input = value.trim().replace(/\s+/g, " ");
  if (!input) return null;

  // 1. ISO YYYY-MM-DD (with optional T/space time suffix)
  const iso = input.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s].*)?$/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    const dt = new Date(Date.UTC(y, m - 1, d, 12));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return dt.toISOString();
    }
    return null;
  }

  // 2. DD MMM YYYY / DD-MMM-YY / DD-MMM-YYYY (e.g. 15-Feb-2025, 15 Feb 25)
  const dMonY = input.match(/^(\d{1,2})[\s/-]+([a-z]{3,9})[\s,/-]+(\d{2,4})(?:\s.*)?$/i);
  if (dMonY) {
    const mon = MONTHS[dMonY[2]!.toLowerCase()];
    if (mon !== undefined) {
      const y = Number(dMonY[3]) < 100 ? 2000 + Number(dMonY[3]) : Number(dMonY[3]);
      const d = Number(dMonY[1]);
      const dt = new Date(Date.UTC(y, mon, d, 12));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === mon && dt.getUTCDate() === d) {
        return dt.toISOString();
      }
    }
  }

  // 3. MMM DD, YYYY (e.g. Feb 15, 2025)
  const monDY = input.match(/^([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?[,\s-]+(\d{2,4})(?:\s.*)?$/i);
  if (monDY) {
    const mon = MONTHS[monDY[1]!.toLowerCase()];
    if (mon !== undefined) {
      const y = Number(monDY[3]) < 100 ? 2000 + Number(monDY[3]) : Number(monDY[3]);
      const d = Number(monDY[2]);
      const dt = new Date(Date.UTC(y, mon, d, 12));
      if (dt.getUTCFullYear() === y && dt.getUTCMonth() === mon && dt.getUTCDate() === d) {
        return dt.toISOString();
      }
    }
  }

  // 4. Numeric DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY (with optional trailing timestamp)
  const dmy = input.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)?$/i);
  if (dmy) {
    const p1 = Number(dmy[1]);
    const p2 = Number(dmy[2]);
    const year = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    // Prefer DD/MM (India standard); fallback to MM/DD only if p2 > 12 and p1 <= 12
    const day = p2 > 12 && p1 <= 12 ? p2 : p1;
    const month = p2 > 12 && p1 <= 12 ? p1 : p2;
    const dt = new Date(Date.UTC(year, month - 1, day, 12));
    if (dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day) {
      return dt.toISOString();
    }
    return null;
  }

  const parsed = new Date(input);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseMinor(value: string): string | null {
  let normalized = value
    .replace(/\((?:dr|cr)\)/gi, "")
    .replace(/[₹$€£,\s]/g, "")
    .replace(/\b(?:cr|dr|inr|rs\.?)\b/gi, "")
    .replace(/\.$/, "");
  if (!normalized || normalized === "-" || normalized === "--" || normalized === "NA") return null;
  if (normalized.startsWith("(") && normalized.endsWith(")")) normalized = `-${normalized.slice(1, -1)}`;
  if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const absolute = normalized.replace(/^[+-]/, "");
  const [whole = "0", fraction = ""] = absolute.split(".");
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return minor > 0n && minor <= 999999999999999999n ? minor.toString() : null;
}

function parseSignedMinor(value: string): bigint | null {
  const cleaned = value
    .replace(/\((?:dr|cr)\)/gi, "")
    .replace(/[₹$€£,\s]/g, "")
    .replace(/\b(?:cr|dr|inr|rs\.?)\b/gi, "")
    .replace(/\.$/, "");
  if (!/^[+-]?\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const neg = cleaned.startsWith("-");
  const abs = cleaned.replace(/^[+-]/, "");
  const [w = "0", f = ""] = abs.split(".");
  const mag = BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
  return neg ? -mag : mag;
}

/**
 * Parses common Indian bank CSV exports (HDFC, SBI, ICICI, Axis, Kotak, PhonePe, Paytm, GPay).
 * Handles metadata banner rows, multi-line quoted narrations, flexible date formats, and balance-inferred Dr/Cr.
 */
export function parseBankStatementCsv(csv: string): { rows: Array<Record<string, unknown>>; detectedDelimiter: string } {
  if (typeof csv !== "string" || !csv.trim() || csv.length > 2_000_000) throw new Error("CSV_INVALID_SIZE");
  const normalizedCsv = csv.replace(/^\uFEFF/, "");
  const rawLines = normalizedCsv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (rawLines.length < 2) throw new Error("CSV_HEADER_OR_ROWS_MISSING");

  const dateAliases = ["date", "transactiondate", "txndate", "valuedate", "postingdate", "trandate", "datetime"];
  const descAliases = ["description", "narration", "transactionnarration", "remarks", "transactionremarks", "particulars", "transactiondetails", "details", "note", "notes"];
  const debitAliases = ["debit", "debitamount", "withdrawal", "withdrawalamt", "withdrawalamount", "dr", "dramount", "paidout", "amountdebited", "spent"];
  const creditAliases = ["credit", "creditamount", "deposit", "depositamt", "depositamount", "cr", "cramount", "paidin", "amountcredited", "received"];
  const amountAliases = ["amount", "transactionamount", "txnamount", "amountinr", "value"];
  const balanceAliases = ["balance", "closingbalance", "availablebalance", "runningbalance"];

  // Scan top 25 raw lines to find the actual table header row and delimiter.
  let delimiter = ",";
  let headerSampleIndex = -1;
  for (let i = 0; i < Math.min(rawLines.length - 1, 25); i += 1) {
    const candidateDel = detectDelimiter(rawLines[i]!);
    let cols: string[];
    try {
      const parsedHeader = splitCsvRecords(rawLines[i]!, candidateDel)[0] ?? [];
      cols = parsedHeader.map(normalizeHeader);
    } catch {
      continue;
    }
    const dIdx = headerIndex(cols, dateAliases);
    const nIdx = headerIndex(cols, descAliases);
    const drIdx = headerIndex(cols, debitAliases, true);
    const crIdx = headerIndex(cols, creditAliases, true);
    const aIdx = headerIndex(cols, amountAliases);
    if (dIdx >= 0 && (nIdx >= 0 || drIdx >= 0 || crIdx >= 0) && (drIdx >= 0 || crIdx >= 0 || aIdx >= 0)) {
      delimiter = candidateDel;
      headerSampleIndex = i;
      break;
    }
  }

  if (headerSampleIndex < 0) throw new Error("CSV_REQUIRED_COLUMNS_MISSING");

  const tableCsv = rawLines.slice(headerSampleIndex).join("\n");
  const records = splitCsvRecords(tableCsv, delimiter);
  if (records.length < 2) throw new Error("CSV_HEADER_OR_ROWS_MISSING");

  const headers = records[0]!.map(normalizeHeader);
  const dateCol = headerIndex(headers, dateAliases);
  const descriptionCol = headerIndex(headers, descAliases);
  const debitCol = headerIndex(headers, debitAliases, true);
  const creditCol = headerIndex(headers, creditAliases, true);
  const amountCol = headerIndex(headers, amountAliases);
  const balanceCol = headerIndex(headers, balanceAliases);
  const typeCol = headerIndex(headers, ["type", "transactiontype", "drcr", "crdr", "debitcredit", "creditdebit", "txntype", "polarity", "indicator"]);
  const currencyCol = headerIndex(headers, ["currency", "ccy"]);
  const merchantCol = headerIndex(headers, ["merchant", "merchantname", "payee", "beneficiary", "paidto", "to"]);

  const rows: Array<Record<string, unknown>> = [];
  let prevBalance: bigint | null = null;

  for (const cells of records.slice(1).slice(0, 2000)) {
    const get = (index: number): string => (index >= 0 ? (cells[index] ?? "").trim() : "");
    const rawDate = get(dateCol);
    const date = parseFlexibleStatementDate(rawDate);
    const rawDesc = get(descriptionCol).slice(0, 500);
    const merchantName = get(merchantCol);
    const description = rawDesc || merchantName || "Statement Transaction";

    // Skip summary/opening/closing balance lines even if they carry a statement date
    const descLower = description.toLowerCase();
    if (/^(?:opening\s+balance|closing\s+balance|brought\s+forward|carried\s+forward|b\/f|c\/f|statement\s+summary|total\s+debit|total\s+credit|grand\s+total)\b/.test(descLower)) {
      const bal = balanceCol >= 0 ? parseSignedMinor(get(balanceCol)) : null;
      if (bal !== null) prevBalance = bal;
      continue;
    }

    // Skip footer/summary/separator lines cleanly when they don't carry a transaction date
    if (!date) {
      const joined = cells.join(" ").toLowerCase();
      if (/opening balance|closing balance|statement summary|total|brought forward|\*\*\*/.test(joined)) {
        const bal = balanceCol >= 0 ? parseSignedMinor(get(balanceCol)) : null;
        if (bal !== null) prevBalance = bal;
        continue;
      }
      rows.push({ invalidCsvRow: cells.join(" | "), reason: `Unrecognized date "${rawDate || "empty"}"` });
      continue;
    }

    let amountText = "";
    let direction: "debit" | "credit" | null = null;

    if (debitCol >= 0 || creditCol >= 0) {
      const debitRaw = get(debitCol);
      const creditRaw = get(creditCol);
      const debit = parseMinor(debitRaw);
      const credit = parseMinor(creditRaw);
      if (debit && !credit) {
        amountText = debitRaw;
        direction = "debit";
      } else if (credit && !debit) {
        amountText = creditRaw;
        direction = "credit";
      } else if (!debit && !credit) {
        // Zero-value or informational non-amount row -> skip cleanly
        const bal = balanceCol >= 0 ? parseSignedMinor(get(balanceCol)) : null;
        if (bal !== null) prevBalance = bal;
        continue;
      }
    }

    if (!direction && amountCol >= 0) {
      amountText = get(amountCol);
      const typeVal = get(typeCol).toLowerCase().replace(/[().\s]/g, "");
      if (
        ["d", "dr", "debit", "withdrawal", "paid", "debited", "sent", "expense", "out"].includes(typeVal) ||
        amountText.startsWith("-") ||
        amountText.startsWith("(") ||
        /\bdr\b|\(dr\)/i.test(amountText)
      ) {
        direction = "debit";
      } else if (
        ["c", "cr", "credit", "deposit", "received", "credited", "income", "refund", "in"].includes(typeVal) ||
        amountText.startsWith("+") ||
        /\bcr\b|\(cr\)/i.test(amountText)
      ) {
        direction = "credit";
      } else if (balanceCol >= 0 && prevBalance !== null) {
        const curBal = parseSignedMinor(get(balanceCol));
        if (curBal !== null && curBal !== prevBalance) {
          direction = curBal < prevBalance ? "debit" : "credit";
        }
      }
      if (!direction) {
        const hint = `${description} ${merchantName}`.toLowerCase();
        if (/\b(salary|refund|cashback|interest|credited|received|deposit)\b/.test(hint)) {
          direction = "credit";
        } else if (/\b(upi|imps|neft|pos|atm|paid|purchase|bill|recharge|swiggy|zomato|amazon|flipkart|uber|ola|zepto|blinkit|debit|withdrawal)\b/.test(hint)) {
          direction = "debit";
        }
      }
      amountText = amountText.replace(/^\+/, "").replace(/\b(cr|dr)\b/gi, "").trim();
    }

    if (balanceCol >= 0) {
      const curBal = parseSignedMinor(get(balanceCol));
      if (curBal !== null) prevBalance = curBal;
    }

    const amountMinor = parseMinor(amountText);
    if (!amountMinor || !direction) {
      rows.push({
        invalidCsvRow: cells.join(" | "),
        reason: "Missing valid positive amount or debit/credit direction.",
      });
      continue;
    }

    rows.push({
      occurredAt: date,
      amountMinor,
      direction,
      description,
      ...(merchantName ? { merchantName } : {}),
      currency: (get(currencyCol) || "INR").toUpperCase().slice(0, 3),
    });
  }

  if (!rows.length) throw new Error("CSV_NO_DATA_ROWS");
  return { rows, detectedDelimiter: delimiter === "\t" ? "tab" : delimiter };
}
