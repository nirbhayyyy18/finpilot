import { inflateRawSync, inflateSync } from "node:zlib";
import { parseFlexibleStatementDate } from "./csv-parser.js";

export interface ParsedStatementTextRow {
  occurredAt: string;
  amountMinor: string;
  direction: "debit" | "credit";
  description: string;
  merchantName?: string;
  currency: string;
}

const DATE_TOKEN_REGEX =
  /\b(\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}[\s/-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,/-]+\d{2,4}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\b/i;

const LEADING_DATE_REGEX =
  /^\s*(?:\d{1,4}\s+)?(\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}[\s/-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,/-]+\d{2,4}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})\b/i;

function amountToMinor(input: string): string | null {
  const cleaned = input
    .replace(/\[\[(?:DR|CR|BAL)\]\]/g, "")
    .replace(/[₹,$\s()+]/g, "")
    .replace(/^-/, "")
    .replace(/\b(?:cr|dr|inr|rs\.?)\b/gi, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole = "0", fraction = ""] = cleaned.split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return amount > 0n && amount <= 999999999999999999n ? amount.toString() : null;
}

function amountToMinorAllowZero(input: string): bigint | null {
  const cleaned = input
    .replace(/\[\[(?:DR|CR|BAL)\]\]/g, "")
    .replace(/[₹,$\s()+]/g, "")
    .replace(/^-/, "")
    .replace(/\b(?:cr|dr|inr|rs\.?)\b/gi, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole = "0", fraction = ""] = cleaned.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function normalizeDescription(value: string): string {
  return value
    .replace(/\[\[(?:DR|CR|BAL)\]\]/g, " ")
    .replace(/\b(?:paid|sent|received|credited|debited|withdrawn|deposited|deducted|payment|transaction|on|at|from|to)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:;,.-]+|[\s:;,.-]+$/g, "")
    .replace(/[|•]+$/g, "")
    .trim()
    .slice(0, 500);
}

/** Parses common UPI statement exports and copied UPI transaction histories. */
export function parseUpiStatementText(text: string): Array<Record<string, unknown>> {
  if (!text.trim() || text.length > 2_000_000) throw new Error("STATEMENT_TEXT_INVALID");
  const rows: Array<Record<string, unknown>> = [];
  const lines = text.replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean);
  for (const line of lines.slice(0, 2000)) {
    const dateMatch = line.match(DATE_TOKEN_REGEX);
    const amountMatch =
      line.match(/(?:₹|INR\s*|Rs\.?\s*)([0-9][0-9,]*(?:\.\d{1,2})?)/i) ??
      line.match(/\b([0-9][0-9,]*\.\d{2})\s*(?:DR|CR)?$/i);
    if (!dateMatch || !amountMatch) continue;
    const occurredAt = parseFlexibleStatementDate(dateMatch[1]!);
    const amountMinor = amountToMinor(amountMatch[1]!);
    const lower = line.toLowerCase();
    let direction: "debit" | "credit" | null = null;
    if (/\b(paid|sent|debit|dr|to\s+[a-z]|payment\s+to)\b/.test(lower) || /\bupi\/dr\b/i.test(line)) direction = "debit";
    if (/\b(received|credited|credit|cr|from\s+[a-z]|payment\s+received)\b/.test(lower) || /\bupi\/cr\b/i.test(line)) direction = "credit";
    const description = normalizeDescription(
      line.replace(dateMatch[0], "").replace(amountMatch[0], "").replace(/\b(?:debit|credit|dr|cr)\b/gi, ""),
    );
    if (!occurredAt || !amountMinor || !direction || !description) {
      rows.push({ invalidStatementLine: line, reason: "Date, amount, direction or description could not be identified confidently." });
      continue;
    }
    rows.push({ occurredAt, amountMinor, direction, description, currency: "INR" });
  }
  if (!rows.length) throw new Error("STATEMENT_NO_TRANSACTIONS");
  return rows;
}

/** Parses bank transaction SMS messages. Each non-empty line should contain one message. */
export function parseBankSmsText(text: string): Array<Record<string, unknown>> {
  if (!text.trim() || text.length > 2_000_000) throw new Error("STATEMENT_TEXT_INVALID");
  const rows: Array<Record<string, unknown>> = [];
  const lines = text.replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean);
  for (const line of lines.slice(0, 2000)) {
    const dateMatch = line.match(DATE_TOKEN_REGEX);
    const amountMatch = line.match(/(?:INR|Rs\.?|₹)\s*([0-9][0-9,]*(?:\.\d{1,2})?)/i);
    if (!dateMatch || !amountMatch) continue;
    const occurredAt = parseFlexibleStatementDate(dateMatch[1]!);
    const amountMinor = amountToMinor(amountMatch[1]!);
    const lower = line.toLowerCase();
    let direction: "debit" | "credit" | null = null;
    if (/\b(debited|withdrawn|spent|sent|paid|purchase|deducted)\b/.test(lower)) direction = "debit";
    if (/\b(credited|received|deposited|refund|cashback)\b/.test(lower)) direction = "credit";
    const description = normalizeDescription(
      line.replace(dateMatch[0], "").replace(amountMatch[0], "").replace(/\b(?:debited|credited|withdrawn|received|deposited|deducted)\b/gi, ""),
    );
    if (!occurredAt || !amountMinor || !direction || !description) {
      rows.push({ invalidSms: line, reason: "Date, INR amount, transaction direction or description could not be identified confidently." });
      continue;
    }
    rows.push({ occurredAt, amountMinor, direction, description, currency: "INR" });
  }
  if (!rows.length) throw new Error("STATEMENT_NO_TRANSACTIONS");
  return rows;
}

function isNumericAmountToken(str: string): boolean {
  const s = str.trim().replace(/[₹$,\s()+-]/g, "").replace(/\b(?:cr|dr)\b/gi, "");
  return /^\d+(?:\.\d{1,2})?$/.test(s) && Number(s) > 0;
}

async function extractWithPdfJs(buffer: Buffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    verbosity: 0,
    disableFontFace: true,
    useSystemFonts: false,
  });
  const doc = await loadingTask.promise;
  const pageLines: string[] = [];
  const maxPages = Math.min(doc.numPages, 150);

  let learnedDebitX: number | null = null;
  let learnedCreditX: number | null = null;
  let learnedBalanceX: number | null = null;

  for (let p = 1; p <= maxPages; p += 1) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rawItems: Array<{ x: number; y: number; width: number; str: string }> = [];

    for (const rawItem of tc.items) {
      if (!rawItem || typeof rawItem !== "object" || !("str" in rawItem)) continue;
      const item = rawItem as { str: string; transform?: number[]; width?: number };
      const cleaned = item.str.replace(/[\u0000-\u001f]/g, " ").trim();
      if (!cleaned) continue;
      const x = Array.isArray(item.transform) ? Number(item.transform[4] ?? 0) : 0;
      const y = Array.isArray(item.transform) ? Number(item.transform[5] ?? 0) : 0;
      const width = typeof item.width === "number" && item.width > 0 ? item.width : cleaned.length * 4.5;
      rawItems.push({ x, y, width, str: cleaned });
    }

    // Sort top-to-bottom then left-to-right and cluster by Y proximity (<= 2.5pt) to avoid grid rounding splits
    rawItems.sort((a, b) => b.y - a.y || a.x - b.x);
    const rowClusters: Array<{ y: number; items: typeof rawItems }> = [];
    for (const it of rawItems) {
      const last = rowClusters[rowClusters.length - 1];
      if (last && Math.abs(last.y - it.y) <= 2.5) {
        last.items.push(it);
      } else {
        rowClusters.push({ y: it.y, items: [it] });
      }
    }

    let pageDebitX = learnedDebitX;
    let pageCreditX = learnedCreditX;
    let pageBalanceX = learnedBalanceX;

    for (const row of rowClusters) {
      row.items.sort((a, b) => a.x - b.x);
      const rowTextLower = row.items.map((i) => i.str).join(" ").toLowerCase();

      // Detect column X-coordinates from table header rows (e.g. "Date Particulars Debit Credit Balance")
      if (
        (/\b(debit|withdrawal|dr)\b/.test(rowTextLower) && /\b(credit|deposit|cr)\b/.test(rowTextLower)) ||
        (/\b(particulars|narration|description)\b/.test(rowTextLower) && /\bbalance\b/.test(rowTextLower))
      ) {
        for (const cell of row.items) {
          const cl = cell.str.toLowerCase();
          const centerX = cell.x + cell.width / 2;
          if (/\b(debit|withdrawal|withdrawals|dr)\b/.test(cl) && !/\b(credit|deposit)\b/.test(cl)) {
            pageDebitX = centerX;
            learnedDebitX = centerX;
          } else if (/\b(credit|deposit|deposits|cr)\b/.test(cl) && !/\b(debit|withdrawal)\b/.test(cl)) {
            pageCreditX = centerX;
            learnedCreditX = centerX;
          } else if (/\b(balance|closing)\b/.test(cl)) {
            pageBalanceX = centerX;
            learnedBalanceX = centerX;
          }
        }
      }

      const hasColumnAnchors = pageDebitX !== null && pageCreditX !== null;
      const lineParts: string[] = [];
      for (const it of row.items) {
        let token = it.str;
        if (hasColumnAnchors && /\d+\.\d{2}/.test(token) && isNumericAmountToken(token)) {
          const cx = it.x + it.width / 2;
          const distDr = Math.abs(cx - pageDebitX!);
          const distCr = Math.abs(cx - pageCreditX!);
          const distBal = pageBalanceX !== null ? Math.abs(cx - pageBalanceX) : Infinity;
          if (distBal < distDr && distBal < distCr && distBal <= 110) {
            token = `${token}[[BAL]]`;
          } else if (distDr < distCr && distDr <= 110) {
            token = `${token}[[DR]]`;
          } else if (distCr < distDr && distCr <= 110) {
            token = `${token}[[CR]]`;
          }
        }
        lineParts.push(token);
      }

      const line = lineParts.join(" ").replace(/\s+/g, " ").trim();
      if (line) pageLines.push(line);
    }
  }

  return pageLines.join("\n").trim();
}

function extractWithLightweightFallback(buffer: Buffer): string {
  const source = buffer.toString("latin1");
  const streams: Buffer[] = [];
  const streamPattern = /<<(.*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const match of source.matchAll(streamPattern)) {
    const dictionary = match[1] ?? "";
    const content = Buffer.from(match[2] ?? "", "latin1");
    if (/\/FlateDecode/.test(dictionary)) {
      try {
        streams.push(inflateSync(content, { maxOutputLength: 10 * 1024 * 1024 }));
      } catch {
        try {
          streams.push(inflateRawSync(content, { maxOutputLength: 10 * 1024 * 1024 }));
        } catch {
          /* Ignore unsupported streams */
        }
      }
    } else if (!/\/Filter\b/.test(dictionary)) {
      streams.push(content);
    }
  }
  const totalDecodedBytes = streams.reduce((total, stream) => total + stream.length, 0);
  if (totalDecodedBytes > 12 * 1024 * 1024) throw new Error("PDF_TEXT_TOO_LARGE");
  const decoded = streams.map((stream) => stream.toString("latin1")).join("\n");
  const chunks: string[] = [];
  const decodePdfString = (raw: string): string => {
    if (raw.startsWith("<") && raw.endsWith(">")) {
      const hex = raw.slice(1, -1).replace(/\s/g, "");
      if (!/^[0-9a-f]*$/i.test(hex) || hex.length % 2 !== 0) return "";
      const bytes = Buffer.from(hex, "hex");
      if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        return new TextDecoder("utf-16be").decode(bytes.subarray(2));
      }
      return bytes.toString("latin1");
    }
    return raw
      .slice(1, -1)
      .replace(/\\([nrtbf()\\])/g, (_whole, char: string) => ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "(": "(", ")": ")", "\\": "\\" })[char] ?? char)
      .replace(/\\[0-7]{1,3}/g, (octal) => String.fromCharCode(parseInt(octal.slice(1), 8)));
  };
  const textBlocks = decoded.match(/BT[\s\S]*?ET/g) ?? [];
  for (const block of textBlocks) {
    const tokenPattern = /(?:T[mMdD*]|\((?:\\.|[^\\)])*\)\s*Tj|<([0-9a-f\s]+)>\s*Tj|\[(.*?)\]\s*TJ|\((?:\\.|[^\\)])*\)\s*['"])/gis;
    for (const token of block.matchAll(tokenPattern)) {
      const full = token[0]!;
      if (/^T[mMdD*]/i.test(full)) {
        chunks.push("\n");
        continue;
      }
      const raw = full.replace(/\s*Tj$|\s*TJ$|\s*['"]$/i, "").trim();
      if (raw.startsWith("[")) {
        const parts = raw.match(/\((?:\\.|[^\\)])*\)|<[0-9a-f\s]+>/gi) ?? [];
        chunks.push(parts.map(decodePdfString).join(""));
      } else {
        chunks.push(decodePdfString(raw));
      }
    }
    chunks.push("\n");
  }
  return chunks
    .join(" ")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** Extracts readable row-structured text from text-based bank PDFs via pdfjs-dist, with fallback for minimal PDF streams. */
export async function extractPdfText(buffer: Buffer): Promise<string> {
  if (buffer.length < 8 || buffer.length > 12 * 1024 * 1024 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("PDF_INVALID_FILE");
  }

  let extracted = "";
  try {
    extracted = await extractWithPdfJs(buffer);
  } catch {
    extracted = "";
  }

  if (extracted.length < 20) {
    try {
      const fallback = extractWithLightweightFallback(buffer);
      if (fallback.length > extracted.length) extracted = fallback;
    } catch (e) {
      if (e instanceof Error && e.message === "PDF_TEXT_TOO_LARGE") throw e;
    }
  }

  if (extracted.length < 20) throw new Error("PDF_TEXT_NOT_EXTRACTABLE");
  return extracted;
}

function isIgnorablePdfNoiseLine(line: string): boolean {
  return /^(?:page\s+\d+(?:\s+of\s+\d+)?|statement of account|account statement|txn\s*date.*balance|date\s+.*particulars|date\s+.*narration|opening balance|closing balance|total\s+debit|total\s+credit|carried forward|brought forward|this is a computer generated)/i.test(
    line,
  );
}

interface CandidatePdfRow {
  occurredAt: string;
  description: string;
  amountMinor: bigint;
  direction: "debit" | "credit" | null;
  balanceMinor: bigint | null;
  rawLine: string;
}

/**
 * Parses Indian bank PDF statements block-by-block, supporting:
 * - pdfjs-dist X-column tags ([[DR]]/[[CR]]/[[BAL]])
 * - Multi-line wrapped narrations between transaction dates
 * - Both ascending (oldest-first) and descending (newest-first, e.g. IDFC/HDFC) running balances
 * - Explicit DR/CR markers and Withdrawal/Deposit/Balance 3-column layouts
 */
export function parsePdfStatementText(text: string): Array<Record<string, unknown>> {
  const rawLines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  // Merge multi-line transaction blocks cleanly (start new block on leading date)
  const blocks: string[] = [];
  for (const line of rawLines) {
    if (isIgnorablePdfNoiseLine(line)) continue;
    if (LEADING_DATE_REGEX.test(line)) {
      blocks.push(line);
    } else if (blocks.length > 0 && blocks[blocks.length - 1]!.length < 600) {
      blocks[blocks.length - 1] = `${blocks[blocks.length - 1]!} ${line}`;
    } else if (DATE_TOKEN_REGEX.test(line)) {
      blocks.push(line);
    }
  }

  // Matches decimal amounts OR currency-prefixed comma amounts, plus optional [[DR]]/[[CR]]/[[BAL]] or DR/CR
  const amountTokenRegex =
    /(?:^|\s)((?:[+-]\s*)?(?:(?:INR|Rs\.?|₹)\s*[0-9][0-9,]*(?:\.\d{1,2})?|[0-9][0-9,]*\.\d{2})(?:\s*(?:DR|CR|DEBIT|CREDIT|\(Dr\)|\(Cr\)))?(?:\[\[(?:DR|CR|BAL)\]\])?)(?=\s|$|[),;])/gi;

  const candidates: CandidatePdfRow[] = [];

  for (const line of blocks) {
    const dateMatch = line.match(DATE_TOKEN_REGEX);
    if (!dateMatch) continue;
    const occurredAt = parseFlexibleStatementDate(dateMatch[1]!);
    if (!occurredAt) continue;

    const afterDate = line.slice((dateMatch.index ?? 0) + dateMatch[0].length);
    const amtMatches = [...afterDate.matchAll(amountTokenRegex)];
    if (amtMatches.length === 0) continue;

    const parsedAmts = amtMatches
      .map((m) => {
        const raw = m[1]!.trim();
        return {
          raw,
          index: m.index ?? 0,
          minor: amountToMinorAllowZero(raw),
          isTaggedDr: raw.includes("[[DR]]") || /\b(?:dr|debit)\b|\(dr\)/i.test(raw) || raw.startsWith("-"),
          isTaggedCr: raw.includes("[[CR]]") || /\b(?:cr|credit)\b|\(cr\)/i.test(raw) || raw.startsWith("+"),
          isTaggedBal: raw.includes("[[BAL]]"),
        };
      })
      .filter((x) => x.minor !== null);

    if (parsedAmts.length === 0) continue;

    // Description is text before the first non-balance monetary amount (strip secondary value date)
    const firstAmtIdx = parsedAmts[0]!.index;
    const rawDescSlice = afterDate
      .slice(0, firstAmtIdx)
      .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, " ")
      .replace(/\b\d{1,2}[\s/-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,/-]+\d{2,4}\b/gi, " ");
    const description = normalizeDescription(rawDescSlice) || "Bank Statement Entry";

    let chosenMinor: bigint | null = null;
    let direction: "debit" | "credit" | null = null;
    let balanceMinor: bigint | null = null;

    const balToken = parsedAmts.find((a) => a.isTaggedBal);
    const drToken = parsedAmts.find((a) => a.isTaggedDr && a.minor! > 0n);
    const crToken = parsedAmts.find((a) => a.isTaggedCr && a.minor! > 0n);

    if (drToken && !crToken) {
      chosenMinor = drToken.minor!;
      direction = "debit";
      balanceMinor = balToken?.minor ?? (parsedAmts.length >= 2 && !parsedAmts[parsedAmts.length - 1]!.isTaggedDr ? parsedAmts[parsedAmts.length - 1]!.minor! : null);
    } else if (crToken && !drToken) {
      chosenMinor = crToken.minor!;
      direction = "credit";
      balanceMinor = balToken?.minor ?? (parsedAmts.length >= 2 && !parsedAmts[parsedAmts.length - 1]!.isTaggedCr ? parsedAmts[parsedAmts.length - 1]!.minor! : null);
    } else if (parsedAmts.length >= 3) {
      const tail = parsedAmts.slice(-3);
      const w = tail[0]!.minor!;
      const d = tail[1]!.minor!;
      const bal = tail[2]!.minor!;
      balanceMinor = bal;
      if (w > 0n && d === 0n) {
        chosenMinor = w;
        direction = "debit";
      } else if (d > 0n && w === 0n) {
        chosenMinor = d;
        direction = "credit";
      }
    } else if (parsedAmts.length === 2) {
      // [Amount, Balance]
      chosenMinor = parsedAmts[0]!.minor!;
      balanceMinor = parsedAmts[1]!.minor!;
      if (parsedAmts[0]!.isTaggedDr) direction = "debit";
      else if (parsedAmts[0]!.isTaggedCr) direction = "credit";
    } else {
      chosenMinor = parsedAmts[0]!.minor!;
      if (parsedAmts[0]!.isTaggedDr) direction = "debit";
      else if (parsedAmts[0]!.isTaggedCr) direction = "credit";
      else {
        const afterAmt = afterDate.slice(parsedAmts[0]!.index + parsedAmts[0]!.raw.length).trim();
        const trailingMarker = afterAmt.match(/^(DR|CR|DEBIT|CREDIT)\b/i)?.[1]?.toLowerCase();
        if (trailingMarker === "dr" || trailingMarker === "debit") direction = "debit";
        else if (trailingMarker === "cr" || trailingMarker === "credit") direction = "credit";
      }
    }

    if (!chosenMinor || chosenMinor <= 0n) continue;
    candidates.push({
      occurredAt,
      description,
      amountMinor: chosenMinor,
      direction,
      balanceMinor,
      rawLine: line,
    });
  }

  // Determine chronological order (ascending vs descending) across rows using exact balance deltas
  let ascMatches = 0;
  let descMatches = 0;
  for (let i = 0; i < candidates.length - 1; i += 1) {
    const cur = candidates[i]!;
    const next = candidates[i + 1]!;
    if (cur.balanceMinor === null || next.balanceMinor === null) continue;
    if (
      cur.balanceMinor - next.amountMinor === next.balanceMinor ||
      cur.balanceMinor + next.amountMinor === next.balanceMinor
    ) {
      ascMatches += 1;
    }
    if (
      next.balanceMinor - cur.amountMinor === cur.balanceMinor ||
      next.balanceMinor + cur.amountMinor === cur.balanceMinor
    ) {
      descMatches += 1;
    }
  }
  const isDescending = descMatches > ascMatches ||
    (candidates.length >= 2 && new Date(candidates[0]!.occurredAt).getTime() > new Date(candidates[candidates.length - 1]!.occurredAt).getTime());

  // Resolve any remaining ambiguous directions using bidirectional balance check, then keyword cues
  const rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i]!;
    let dir = c.direction;

    if (!dir && c.balanceMinor !== null) {
      if (isDescending && i < candidates.length - 1 && candidates[i + 1]!.balanceMinor !== null) {
        const olderBal = candidates[i + 1]!.balanceMinor!;
        if (c.balanceMinor < olderBal) dir = "debit";
        else if (c.balanceMinor > olderBal) dir = "credit";
      } else if (!isDescending && i > 0 && candidates[i - 1]!.balanceMinor !== null) {
        const olderBal = candidates[i - 1]!.balanceMinor!;
        if (c.balanceMinor < olderBal) dir = "debit";
        else if (c.balanceMinor > olderBal) dir = "credit";
      }
    }

    if (!dir) {
      const lower = c.rawLine.toLowerCase();
      if (/\b(salary|refund|cashback|interest|credited|received|deposit|neftinw|impsinw|\binw\b)\b/.test(lower)) {
        dir = "credit";
      } else if (/\b(upi|imps|neft|pos|atm|paid|purchase|bill|recharge|swiggy|zomato|amazon|flipkart|debit|withdrawal|transfer|card)\b/.test(lower)) {
        dir = "debit";
      } else {
        // Default unknown single-entry statement line with amount to debit rather than silently dropping the transaction
        dir = "debit";
      }
    }

    rows.push({
      occurredAt: c.occurredAt,
      amountMinor: c.amountMinor.toString(),
      direction: dir,
      description: c.description,
      currency: "INR",
    });
    if (rows.length >= 2000) break;
  }

  // Final fallback for single-line flattened PDFs
  if (rows.length === 0) {
    const pattern = /(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2})\s+(.{3,180}?)\s*(DR|CR|DEBIT|CREDIT)?\s*(?:INR\s*|₹\s*)?([0-9][0-9,]*(?:\.\d{1,2})?)\s*(DR|CR|DEBIT|CREDIT)?\b/gi;
    for (const match of text.matchAll(pattern)) {
      const date = parseFlexibleStatementDate(match[1]!);
      const amountMinor = amountToMinor(match[4]!);
      const marker = (match[5] || match[3] || "").toLowerCase();
      const description = normalizeDescription(match[2]!);
      const direction = ["dr", "debit"].includes(marker) ? "debit" : ["cr", "credit"].includes(marker) ? "credit" : null;
      if (!date || !amountMinor || !direction || !description) continue;
      rows.push({ occurredAt: date, amountMinor, direction, description, currency: "INR" });
      if (rows.length >= 2000) break;
    }
  }

  if (!rows.length) throw new Error("PDF_TRANSACTIONS_NOT_RECOGNIZED");
  return rows;
}
