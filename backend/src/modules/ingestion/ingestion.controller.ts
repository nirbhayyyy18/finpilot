import { createHash, randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { withUserContext } from "../../db/with-user-context.js";
import { accounts, categories, ingestionRows, ingestions, merchants, merchantRules, transactions } from "../../db/schema/index.js";
import { parseBankStatementCsv } from "./csv-parser.js";
import { categorizeWithCascade } from "../categorization/categorization.service.js";
import { ensureDefaultCategoriesForUser } from "../categories/default-categories.service.js";
import { extractPdfText, parseBankSmsText, parsePdfStatementText, parseUpiStatementText } from "./text-parser.js";
import { syncBudgetAlertsForDates } from "../budgets/budgets.controller.js";

const parsedRowSchema = z.object({
  occurredAt: z.coerce.date(),
  amountMinor: z.string().regex(/^\d{1,18}$/).refine((v) => BigInt(v) > 0n),
  direction: z.enum(["debit", "credit"]),
  description: z.string().trim().min(1).max(500),
  merchantName: z.string().trim().max(180).optional(),
  currency: z.string().length(3).default("INR"),
  categoryId: z.string().uuid().optional(),
});
const fail = (res: Response, message: string, status = 400): void => { res.status(status).json({ success: false, message }); };

export async function listIngestions(req: Request, res: Response): Promise<void> {
  try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(ingestions).where(eq(ingestions.userId, req.auth!.id)).orderBy(desc(ingestions.createdAt)).limit(50)); res.json({ success: true, count: data.length, data }); }
  catch (e) { console.error(e); fail(res, "Unable to fetch imports.", 500); }
}

/** Accepts normalized statement rows. File parsing/storage is deliberately kept at the edge. */
export async function createIngestionPreview(req: Request, res: Response): Promise<void> {
  const schema = z.object({ accountId: z.string().uuid().optional(), fileType: z.enum(["csv", "pdf", "upi", "sms", "manual"]).default("manual"), bankDetected: z.string().max(120).optional(), rows: z.array(z.unknown()).min(1).max(2000) });
  const body = schema.safeParse(req.body); if (!body.success) { fail(res, "Provide 1 to 2000 statement rows."); return; }
  const validated = body.data.rows.map((row) => parsedRowSchema.safeParse(row));
  try {
    const result = await withUserContext(req.auth!.id, async (tx) => {
      if (body.data.accountId) { const [account] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, body.data.accountId), eq(accounts.userId, req.auth!.id))).limit(1); if (!account) throw new Error("ACCOUNT_NOT_FOUND"); }
      const [batch] = await tx.insert(ingestions).values({ userId: req.auth!.id, accountId: body.data.accountId ?? null, fileKey: `inline:${randomUUID()}`, fileType: body.data.fileType, bankDetected: body.data.bankDetected ?? null, status: "review", progress: 100, totalRows: body.data.rows.length, completedAt: new Date() }).returning();
      if (!batch) throw new Error("BATCH_CREATE_FAILED");
      const rows = body.data.rows.map((raw, index) => {
        const parsed = validated[index];
        return { ingestionId: batch.id, rowNo: index + 1, raw: { input: raw }, parsed: parsed?.success ? { ...parsed.data, occurredAt: parsed.data.occurredAt.toISOString() } : null, status: parsed?.success ? "pending" as const : "rejected" as const };
      });
      const savedRows = await tx.insert(ingestionRows).values(rows).returning();
      return { batch, rows: savedRows, validRows: validated.filter((x) => x.success).length, rejectedRows: validated.filter((x) => !x.success).length };
    });
    res.status(201).json({ success: true, message: "Statement preview created.", data: result });
  } catch (e) { if (e instanceof Error && e.message === "ACCOUNT_NOT_FOUND") { fail(res, "Account not found.", 404); return; } console.error(e); fail(res, "Unable to create statement preview.", 500); }
}

/** Accepts CSV text from the client and routes parsed rows through the same review workflow. */
export async function createCsvIngestionPreview(req: Request, res: Response): Promise<void> {
  const body = z.object({ accountId: z.string().uuid().optional(), csv: z.string().min(1).max(2_000_000), bankDetected: z.string().max(120).optional() }).safeParse(req.body);
  if (!body.success) { fail(res, "Provide CSV text (maximum 2 MB) and an optional account ID."); return; }
  try {
    const parsed = parseBankStatementCsv(body.data.csv);
    req.body = { accountId: body.data.accountId, fileType: "csv", bankDetected: body.data.bankDetected, rows: parsed.rows };
    await createIngestionPreview(req, res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "CSV_PARSE_FAILED";
    const known = ["CSV_INVALID_SIZE", "CSV_HEADER_OR_ROWS_MISSING", "CSV_REQUIRED_COLUMNS_MISSING", "CSV_NO_DATA_ROWS", "CSV_UNCLOSED_QUOTE"];
    fail(res, known.includes(message) ? message.replaceAll("_", " ").toLowerCase() : "Unable to parse statement CSV.");
  }
}


/** Parses a copied UPI statement/history into the existing review-and-commit workflow. */
export async function createUpiIngestionPreview(req: Request, res: Response): Promise<void> {
  const body = z.object({ accountId: z.string().uuid().optional(), text: z.string().min(1).max(2_000_000), bankDetected: z.string().max(120).optional() }).safeParse(req.body);
  if (!body.success) { fail(res, "Provide UPI statement text (maximum 2 MB) and an optional account ID."); return; }
  try {
    const rows = parseUpiStatementText(body.data.text);
    req.body = { accountId: body.data.accountId, fileType: "upi", bankDetected: body.data.bankDetected, rows };
    await createIngestionPreview(req, res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "UPI_PARSE_FAILED";
    const known = ["STATEMENT_TEXT_INVALID", "STATEMENT_NO_TRANSACTIONS"];
    fail(res, known.includes(message) ? message.replaceAll("_", " ").toLowerCase() : "Unable to parse UPI statement text.");
  }
}

/** Parses bank SMS messages (one message per line) into the review workflow. */
export async function createSmsIngestionPreview(req: Request, res: Response): Promise<void> {
  const body = z.object({ accountId: z.string().uuid().optional(), text: z.string().min(1).max(2_000_000), bankDetected: z.string().max(120).optional() }).safeParse(req.body);
  if (!body.success) { fail(res, "Provide bank SMS text (maximum 2 MB) and an optional account ID."); return; }
  try {
    const rows = parseBankSmsText(body.data.text);
    req.body = { accountId: body.data.accountId, fileType: "sms", bankDetected: body.data.bankDetected, rows };
    await createIngestionPreview(req, res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "SMS_PARSE_FAILED";
    const known = ["STATEMENT_TEXT_INVALID", "STATEMENT_NO_TRANSACTIONS"];
    fail(res, known.includes(message) ? message.replaceAll("_", " ").toLowerCase() : "Unable to parse bank SMS text.");
  }
}

/** Accepts a raw application/pdf request body; no files are persisted on the server. */
export async function createPdfIngestionPreview(req: Request, res: Response): Promise<void> {
  const accountId = typeof req.query.accountId === "string" ? z.string().uuid().safeParse(req.query.accountId) : null;
  const bankDetected = typeof req.query.bankDetected === "string" ? req.query.bankDetected.slice(0, 120) : undefined;
  if (accountId && !accountId.success) { fail(res, "Invalid account ID."); return; }
  if (!Buffer.isBuffer(req.body)) { fail(res, "Upload the PDF as application/pdf request data."); return; }
  try {
    const extractedText = await extractPdfText(req.body);
    const rows = parsePdfStatementText(extractedText);
    req.body = { accountId: accountId?.success ? accountId.data : undefined, fileType: "pdf", bankDetected, rows };
    await createIngestionPreview(req, res);
  } catch (error) {
    const message = error instanceof Error ? error.message : "PDF_PARSE_FAILED";
    const known = ["PDF_INVALID_FILE", "PDF_TEXT_NOT_EXTRACTABLE", "PDF_TRANSACTIONS_NOT_RECOGNIZED"];
    fail(res, known.includes(message) ? message.replaceAll("_", " ").toLowerCase() : "Unable to parse PDF statement.");
  }
}

export async function getIngestion(req: Request, res: Response): Promise<void> {
  const id = z.string().uuid().safeParse(req.params.id); if (!id.success) { fail(res, "Invalid import ID."); return; }
  try { const data = await withUserContext(req.auth!.id, async (tx) => { const [batch] = await tx.select().from(ingestions).where(and(eq(ingestions.id, id.data), eq(ingestions.userId, req.auth!.id))).limit(1); if (!batch) return null; const rows = await tx.select().from(ingestionRows).where(eq(ingestionRows.ingestionId, id.data)).orderBy(ingestionRows.rowNo); return { batch, rows }; }); if (!data) { fail(res, "Import not found.", 404); return; } res.json({ success: true, data }); }
  catch (e) { console.error(e); fail(res, "Unable to fetch import.", 500); }
}

export async function updateIngestionRows(req: Request, res: Response): Promise<void> {
  const id = z.string().uuid().safeParse(req.params.id); const body = z.object({ rows: z.array(z.object({ id: z.string().uuid(), status: z.enum(["accepted", "rejected"]), categoryId: z.string().uuid().optional() })).min(1).max(2000) }).safeParse(req.body);
  if (!id.success || !body.success) { fail(res, "Invalid row updates."); return; }
  try { await withUserContext(req.auth!.id, async (tx) => {
    const [batch] = await tx.select({ id: ingestions.id }).from(ingestions).where(and(eq(ingestions.id, id.data), eq(ingestions.userId, req.auth!.id))).limit(1); if (!batch) throw new Error("BATCH_NOT_FOUND");
    const ids = body.data.rows.map((x) => x.id); const existing = await tx.select({ id: ingestionRows.id }).from(ingestionRows).where(and(eq(ingestionRows.ingestionId, id.data), inArray(ingestionRows.id, ids))); if (existing.length !== new Set(ids).size) throw new Error("INVALID_ROWS");
    for (const row of body.data.rows) {
      if (row.categoryId) { const [category] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, row.categoryId), or(eq(categories.userId, req.auth!.id), isNull(categories.userId)))).limit(1); if (!category) throw new Error("INVALID_CATEGORY"); }
      await tx.update(ingestionRows).set({ status: row.status, ...(row.categoryId ? { proposedCategoryId: row.categoryId } : {}) }).where(eq(ingestionRows.id, row.id));
    }
  }); res.json({ success: true, message: "Import rows updated." }); }
  catch (e) { const m = e instanceof Error ? e.message : ""; if (m === "BATCH_NOT_FOUND") { fail(res, "Import not found.", 404); return; } if (m === "INVALID_ROWS" || m === "INVALID_CATEGORY") { fail(res, "One or more rows or categories are invalid."); return; } console.error(e); fail(res, "Unable to update import rows.", 500); }
}

export async function commitIngestion(req: Request, res: Response): Promise<void> {
  const id = z.string().uuid().safeParse(req.params.id); if (!id.success) { fail(res, "Invalid import ID."); return; }
  const body = z.object({ accountId: z.string().uuid().optional() }).safeParse(req.body ?? {});
  if (!body.success) { fail(res, "Invalid commit account ID."); return; }
  try {
    const result = await withUserContext(req.auth!.id, async (tx) => {
      const [batch] = await tx.select().from(ingestions).where(and(eq(ingestions.id, id.data), eq(ingestions.userId, req.auth!.id))).limit(1); if (!batch) throw new Error("BATCH_NOT_FOUND");
      if (batch.status !== "review") throw new Error("BATCH_NOT_REVIEW");

      let effectiveAccountId = body.data.accountId ?? batch.accountId ?? null;
      if (effectiveAccountId) {
        const [owned] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, effectiveAccountId), eq(accounts.userId, req.auth!.id), isNull(accounts.archivedAt))).limit(1);
        if (!owned) throw new Error("ACCOUNT_NOT_FOUND");
      } else {
        const [firstActive] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.userId, req.auth!.id), isNull(accounts.archivedAt))).limit(1);
        effectiveAccountId = firstActive?.id ?? null;
      }
      if (!effectiveAccountId) throw new Error("ACCOUNT_REQUIRED");
      if (effectiveAccountId !== batch.accountId) {
        await tx.update(ingestions).set({ accountId: effectiveAccountId }).where(eq(ingestions.id, batch.id));
      }

      const rows = await tx.select().from(ingestionRows).where(and(eq(ingestionRows.ingestionId, id.data), eq(ingestionRows.status, "accepted"))).orderBy(asc(ingestionRows.rowNo));
      const userCategories = await ensureDefaultCategoriesForUser(tx, req.auth!.id);
      const rules = await tx.select().from(merchantRules).where(eq(merchantRules.userId, req.auth!.id)).orderBy(desc(merchantRules.priority));
      const merchantDirectory = await tx.select({ id: merchants.id, canonicalName: merchants.canonicalName, aliases: merchants.aliases, defaultCategoryId: merchants.defaultCategoryId }).from(merchants);
      const baseCounts = new Map<string, number>();
      let llmFallbacksUsed = 0;
      let imported = 0; let duplicates = 0; let autoCategorized = 0; let needsReview = 0;
      const importedDates: Date[] = [];
      for (const row of rows) {
        const parsed = parsedRowSchema.safeParse(row.parsed);
        if (!parsed.success) { await tx.update(ingestionRows).set({ status: "rejected" }).where(eq(ingestionRows.id, row.id)); continue; }
        const explicitCategoryId = row.proposedCategoryId ?? parsed.data.categoryId ?? null;
        if (explicitCategoryId) { const [category] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, explicitCategoryId), or(eq(categories.userId, req.auth!.id), isNull(categories.userId)))).limit(1); if (!category) { await tx.update(ingestionRows).set({ status: "rejected" }).where(eq(ingestionRows.id, row.id)); continue; } }
        const automaticMatch = explicitCategoryId
          ? null
          : await categorizeWithCascade({
              merchantName: parsed.data.merchantName,
              description: parsed.data.description,
              direction: parsed.data.direction,
              rules,
              merchants: merchantDirectory,
              categories: userCategories,
              allowLlm: llmFallbacksUsed < 15,
            });
        if (automaticMatch?.matchedBy === "llm_fallback") llmFallbacksUsed += 1;
        const categoryId = explicitCategoryId ?? automaticMatch?.categoryId ?? null;
        const categorySource = explicitCategoryId ? "user" as const : automaticMatch?.source ?? null;
        const confidence = explicitCategoryId ? 1 : automaticMatch?.confidence ?? null;
        const rowNeedsReview = !categoryId || (confidence !== null && confidence < 0.7);
        const baseKey = [effectiveAccountId, parsed.data.occurredAt.toISOString(), parsed.data.amountMinor, parsed.data.direction, parsed.data.description.toLowerCase()].join("|");
        const occ = (baseCounts.get(baseKey) ?? 0) + 1;
        baseCounts.set(baseKey, occ);
        const hashInput = occ === 1 ? baseKey : `${baseKey}|#${occ}`;
        const hash = createHash("sha256").update(hashInput).digest("hex");
        const [inserted] = await tx.insert(transactions).values({ userId: req.auth!.id, accountId: effectiveAccountId, occurredAt: parsed.data.occurredAt, amountMinor: BigInt(parsed.data.amountMinor), direction: parsed.data.direction, currency: parsed.data.currency.toUpperCase(), rawDescription: parsed.data.description, merchantName: parsed.data.merchantName ?? null, categoryId, categorySource, categoryConfidence: confidence, needsReview: rowNeedsReview, ingestionId: batch.id, dedupeHash: hash }).onConflictDoNothing().returning({ id: transactions.id });
        if (inserted) { imported += 1; importedDates.push(parsed.data.occurredAt); if (automaticMatch) autoCategorized += 1; if (rowNeedsReview) needsReview += 1; } else { duplicates += 1; await tx.update(ingestionRows).set({ status: "duplicate" }).where(eq(ingestionRows.id, row.id)); }
      }
      await syncBudgetAlertsForDates(tx, req.auth!.id, importedDates);
      await tx.update(ingestions).set({ status: "committed", progress: 100, completedAt: new Date() }).where(eq(ingestions.id, id.data));
      return { imported, duplicates, reviewed: rows.length, autoCategorized, needsReview };
    });
    res.json({ success: true, message: "Statement import committed.", data: result });
  } catch (e) { const m = e instanceof Error ? e.message : ""; if (m === "BATCH_NOT_FOUND") { fail(res, "Import not found.", 404); return; } if (m === "ACCOUNT_NOT_FOUND") { fail(res, "Selected account was not found.", 404); return; } if (m === "ACCOUNT_REQUIRED") { fail(res, "Create or select an account before committing this import."); return; } if (m === "BATCH_NOT_REVIEW") { fail(res, "Only imports awaiting review can be committed.", 409); return; } console.error(e); fail(res, "Unable to commit statement import.", 500); }
}
