import type { Request, Response } from "express";
import { and, asc, eq, ilike, isNull } from "drizzle-orm";
import { z } from "zod";
import { withUserContext } from "../../db/with-user-context.js";
import { categories, merchants } from "../../db/schema/index.js";

const fail = (res: Response, message: string, status = 400): void => { res.status(status).json({ success: false, message }); };
const adminOnly = (req: Request, res: Response): boolean => { if (!(["admin", "super_admin", "system_admin"].includes(req.auth!.role))) { fail(res, "Administrator access required.", 403); return false; } return true; };
const idSchema = z.string().uuid();

export async function listMerchants(req: Request, res: Response): Promise<void> {
  const q = z.string().trim().max(100).optional().safeParse(req.query.q); if (!q.success) { fail(res, "Invalid search query."); return; }
  try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(merchants).where(q.data ? ilike(merchants.canonicalName, `%${q.data}%`) : undefined).orderBy(asc(merchants.canonicalName)).limit(100)); res.json({ success: true, count: data.length, data }); }
  catch (e) { console.error(e); fail(res, "Unable to fetch merchants.", 500); }
}

const merchantSchema = z.object({ canonicalName: z.string().trim().min(1).max(160), aliases: z.array(z.string().trim().min(1).max(160)).max(30).default([]), defaultCategoryId: idSchema.optional(), logoUrl: z.string().url().optional(), website: z.string().url().optional() });
export async function createMerchant(req: Request, res: Response): Promise<void> {
  if (!adminOnly(req, res)) return;
  const p = merchantSchema.safeParse(req.body); if (!p.success) { fail(res, "Invalid merchant details."); return; }
  try { const [item] = await withUserContext(req.auth!.id, async (tx) => { if (p.data.defaultCategoryId) { const [category] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, p.data.defaultCategoryId), isNull(categories.userId))).limit(1); if (!category) throw new Error("SYSTEM_CATEGORY_NOT_FOUND"); } return tx.insert(merchants).values({ ...p.data, defaultCategoryId: p.data.defaultCategoryId ?? null, logoUrl: p.data.logoUrl ?? null, website: p.data.website ?? null }).returning(); }); res.status(201).json({ success: true, data: item }); }
  catch (e) { if (e instanceof Error && e.message === "SYSTEM_CATEGORY_NOT_FOUND") { fail(res, "Default category must be a system category."); return; } console.error(e); fail(res, "Unable to create merchant. Canonical name may already exist.", 409); }
}

export async function updateMerchant(req: Request, res: Response): Promise<void> {
  if (!adminOnly(req, res)) return;
  const id = idSchema.safeParse(req.params.id); const p = merchantSchema.partial().safeParse(req.body); if (!id.success || !p.success || Object.keys(p.data).length === 0) { fail(res, "Invalid merchant update."); return; }
  try { const [item] = await withUserContext(req.auth!.id, async (tx) => { if (p.data.defaultCategoryId) { const [category] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, p.data.defaultCategoryId), isNull(categories.userId))).limit(1); if (!category) throw new Error("SYSTEM_CATEGORY_NOT_FOUND"); } return tx.update(merchants).set(p.data).where(eq(merchants.id, id.data)).returning(); }); if (!item) { fail(res, "Merchant not found.", 404); return; } res.json({ success: true, data: item }); }
  catch (e) { if (e instanceof Error && e.message === "SYSTEM_CATEGORY_NOT_FOUND") { fail(res, "Default category must be a system category."); return; } console.error(e); fail(res, "Unable to update merchant.", 409); }
}

export async function deleteMerchant(req: Request, res: Response): Promise<void> {
  if (!adminOnly(req, res)) return;
  const id = idSchema.safeParse(req.params.id); if (!id.success) { fail(res, "Invalid merchant ID."); return; }
  try { const [item] = await withUserContext(req.auth!.id, (tx) => tx.delete(merchants).where(eq(merchants.id, id.data)).returning({ id: merchants.id })); if (!item) { fail(res, "Merchant not found.", 404); return; } res.json({ success: true, message: "Merchant deleted." }); }
  catch (e) { console.error(e); fail(res, "Unable to delete merchant. It may be referenced by transactions.", 409); }
}
