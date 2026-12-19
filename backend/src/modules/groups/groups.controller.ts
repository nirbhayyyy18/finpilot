import type { Request, Response } from "express";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { pool } from "../../db/index.js";
import { withUserContext } from "../../db/with-user-context.js";
import { expenseShares, groupExpenses, groupMembers, groups } from "../../db/schema/index.js";
import { calculateGroupSettlement, computeExpenseShares } from "./group-settlement.js";

const uuid = z.string().uuid();
const amount = z.string().regex(/^\d+$/).refine((x) => BigInt(x) > 0n);
const fail = (res: Response, message: string, status = 400): void => { res.status(status).json({ success: false, message }); };


export async function createGroup(req: Request, res: Response): Promise<void> {
  const body = z.object({
    name: z.string().trim().min(1).max(100),
  }).safeParse(req.body);

  if (!body.success) {
    fail(res, "Group name is required.");
    return;
  }

  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      // Generate UUID before insertion.
      const groupId = randomUUID();

      // Insert without RETURNING because of the current
      // AFTER INSERT trigger and SELECT RLS policy interaction.
      await tx.insert(groups).values({
        id: groupId,
        name: body.data.name,
        createdBy: req.auth!.id,
      });

      // Database trigger automatically adds creator as admin.
      // Fetch the group in the next SQL statement.
      const [group] = await tx
        .select()
        .from(groups)
        .where(eq(groups.id, groupId))
        .limit(1);

      if (!group) {
        throw new Error("CREATE_FAILED");
      }

      return group;
    });

    res.status(201).json({
      success: true,
      data,
    });
  } catch (error) {
    console.error("Group creation failed:", error);
    fail(res, "Unable to create group.", 500);
  }
}

export async function listGroups(req: Request, res: Response): Promise<void> {
  try { const data = await withUserContext(req.auth!.id, (tx) => tx.select().from(groups).orderBy(desc(groups.id))); res.json({ success: true, count: data.length, data }); }
  catch (e) { console.error(e); fail(res, "Unable to fetch groups.", 500); }
}

export async function addGroupMember(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id);
  const body = z.object({ userId: uuid.optional(), email: z.string().email().optional() })
    .refine((x) => Boolean(x.userId || x.email), "Provide userId or email.")
    .safeParse(req.body);
  if (!id.success || !body.success) { fail(res, "Invalid group or member details."); return; }

  try {
    let targetUserId = body.data.userId;
    if (!targetUserId && body.data.email) {
      const lookup = await pool.query<{ user_id: string }>(
        `SELECT user_id FROM public.auth_get_user_by_email($1)`,
        [body.data.email.trim().toLowerCase()],
      );
      targetUserId = lookup.rows[0]?.user_id;
      if (!targetUserId) { fail(res, "User with that email was not found.", 404); return; }
    }
    const [member] = await withUserContext(req.auth!.id, (tx) =>
      tx.insert(groupMembers).values({ groupId: id.data, userId: targetUserId!, role: "member" }).returning(),
    );
    if (!member) throw new Error("MEMBER_CREATE_FAILED");
    res.status(201).json({ success: true, data: member });
  } catch (e) { console.error(e); fail(res, "Unable to add member. Confirm you created this group and the user exists.", 403); }
}

export async function removeGroupMember(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id); const userId = uuid.safeParse(req.params.userId); if (!id.success || !userId.success) { fail(res, "Invalid group or user ID."); return; }
  try { const [removed] = await withUserContext(req.auth!.id, (tx) => tx.delete(groupMembers).where(and(eq(groupMembers.groupId, id.data), eq(groupMembers.userId, userId.data))).returning({ userId: groupMembers.userId })); if (!removed) { fail(res, "Group member not found or not permitted.", 404); return; } res.json({ success: true, message: "Group member removed." }); }
  catch (e) { console.error(e); fail(res, "Unable to remove group member.", 500); }
}

export async function listGroupExpenses(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id); if (!id.success) { fail(res, "Invalid group ID."); return; }
  try { const data = await withUserContext(req.auth!.id, async (tx) => { const expenses = await tx.select().from(groupExpenses).where(eq(groupExpenses.groupId, id.data)).orderBy(desc(groupExpenses.occurredAt)); const result = await Promise.all(expenses.map(async (expense) => { const shares = await tx.select().from(expenseShares).where(eq(expenseShares.expenseId, expense.id)); return { ...expense, amountMinor: expense.amountMinor.toString(), shares: shares.map((share) => ({ ...share, shareMinor: share.shareMinor.toString() })) }; })); return result; }); res.json({ success: true, count: data.length, data }); }
  catch (e) { console.error(e); fail(res, "Unable to fetch group expenses.", 500); }
}

export async function createGroupExpense(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id);
  const body = z.object({
    amountMinor: amount,
    description: z.string().trim().min(1).max(250),
    occurredAt: z.coerce.date(),
    splitMode: z.enum(["exact", "equal", "percent"]).default("exact"),
    shares: z.array(z.object({ userId: uuid, shareMinor: amount })).min(1).max(100).optional(),
    memberIds: z.array(uuid).min(1).max(100).optional(),
    percentages: z.array(z.object({ userId: uuid, percent: z.number().positive().max(100) })).min(1).max(100).optional(),
  }).safeParse(req.body);
  if (!id.success || !body.success) { fail(res, "Invalid group expense details."); return; }

  let computedShares: Array<{ userId: string; shareMinor: bigint }>;
  try {
    if (body.data.splitMode === "equal") {
      if (!body.data.memberIds?.length) { fail(res, "Provide memberIds for equal split."); return; }
      computedShares = computeExpenseShares({
        amountMinor: BigInt(body.data.amountMinor),
        paidBy: req.auth!.id,
        mode: "equal",
        participants: body.data.memberIds.map((userId) => ({ userId })),
      });
    } else if (body.data.splitMode === "percent") {
      if (!body.data.percentages?.length) { fail(res, "Provide percentages for percent split."); return; }
      computedShares = computeExpenseShares({
        amountMinor: BigInt(body.data.amountMinor),
        paidBy: req.auth!.id,
        mode: "percent",
        participants: body.data.percentages.map((p) => ({ userId: p.userId, percentBps: Math.round(p.percent * 100) })),
      });
    } else {
      if (!body.data.shares?.length) { fail(res, "Provide shares for exact split."); return; }
      computedShares = computeExpenseShares({
        amountMinor: BigInt(body.data.amountMinor),
        paidBy: req.auth!.id,
        mode: "exact",
        participants: body.data.shares,
      });
    }
  } catch (splitError) {
    const code = splitError instanceof Error ? splitError.message : "INVALID_SPLIT_INPUT";
    fail(res, code === "SPLIT_SUM_MISMATCH" ? "The sum of member shares must equal the expense amount." : "Invalid split allocation.");
    return;
  }

  try { const data = await withUserContext(req.auth!.id, async (tx) => {
    const [expense] = await tx.insert(groupExpenses).values({ groupId: id.data, paidBy: req.auth!.id, amountMinor: BigInt(body.data.amountMinor), description: body.data.description, occurredAt: body.data.occurredAt }).returning();
    if (!expense) throw new Error("EXPENSE_CREATE_FAILED");
    await tx.insert(expenseShares).values(computedShares.map((share) => ({ expenseId: expense.id, userId: share.userId, shareMinor: share.shareMinor })));
    return { ...expense, amountMinor: expense.amountMinor.toString(), shares: computedShares.map((s) => ({ userId: s.userId, shareMinor: s.shareMinor.toString() })) };
  }); res.status(201).json({ success: true, data }); }
  catch (e) { console.error(e); fail(res, "Unable to create group expense. Ensure every split user belongs to this group.", 403); }
}

export async function settleGroupBalance(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id);
  const body = z.object({ fromUserId: uuid.optional(), toUserId: uuid }).safeParse(req.body);
  if (!id.success || !body.success) { fail(res, "Invalid settlement request."); return; }
  const debtorId = body.data.fromUserId ?? req.auth!.id;
  const creditorId = body.data.toUserId;

  try {
    const settledCount = await withUserContext(req.auth!.id, async (tx) => {
      const expenses = await tx.select({ id: groupExpenses.id }).from(groupExpenses).where(and(eq(groupExpenses.groupId, id.data), eq(groupExpenses.paidBy, creditorId)));
      if (!expenses.length) return 0;
      const updated = await tx
        .update(expenseShares)
        .set({ settledAt: new Date() })
        .where(and(inArray(expenseShares.expenseId, expenses.map((e) => e.id)), eq(expenseShares.userId, debtorId), isNull(expenseShares.settledAt)))
        .returning({ expenseId: expenseShares.expenseId });
      return updated.length;
    });
    res.json({ success: true, data: { groupId: id.data, fromUserId: debtorId, toUserId: creditorId, settledSharesCount: settledCount } });
  } catch (e) { console.error("Settle group balance:", e); fail(res, "Unable to settle group balance.", 403); }
}

export async function settleGroupShare(req: Request, res: Response): Promise<void> {
  const expenseId = uuid.safeParse(req.params.expenseId); const userId = uuid.safeParse(req.params.userId); if (!expenseId.success || !userId.success) { fail(res, "Invalid expense or user ID."); return; }
  try { const [share] = await withUserContext(req.auth!.id, (tx) => tx.update(expenseShares).set({ settledAt: new Date() }).where(and(eq(expenseShares.expenseId, expenseId.data), eq(expenseShares.userId, userId.data))).returning()); if (!share) { fail(res, "Share not found or not permitted.", 404); return; } res.json({ success: true, data: { ...share, shareMinor: share.shareMinor.toString() } }); }
  catch (e) { console.error(e); fail(res, "Unable to settle share. Only the share recipient, expense payer, or group admin can update settlement.", 403); }
}

export async function listGroupMembers(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id); if (!id.success) { fail(res, "Invalid group ID."); return; }
  try { const members = await withUserContext(req.auth!.id, (tx) => tx.select().from(groupMembers).where(eq(groupMembers.groupId, id.data))); res.json({ success: true, count: members.length, data: members }); }
  catch (e) { console.error(e); fail(res, "Unable to fetch group members.", 500); }
}
export async function updateGroup(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id); const body = z.object({ name: z.string().trim().min(1).max(100) }).safeParse(req.body); if (!id.success || !body.success) { fail(res, "Invalid group update."); return; }
  try { const [group] = await withUserContext(req.auth!.id, (tx) => tx.update(groups).set({ name: body.data.name }).where(eq(groups.id, id.data)).returning()); if (!group) { fail(res, "Group not found or not permitted.", 404); return; } res.json({ success: true, data: group }); }
  catch (e) { console.error(e); fail(res, "Unable to update group.", 403); }
}
export async function deleteGroup(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id); if (!id.success) { fail(res, "Invalid group ID."); return; }
  try { const [group] = await withUserContext(req.auth!.id, (tx) => tx.delete(groups).where(eq(groups.id, id.data)).returning({ id: groups.id })); if (!group) { fail(res, "Group not found or not permitted.", 404); return; } res.json({ success: true, message: "Group deleted." }); }
  catch (e) { console.error(e); fail(res, "Unable to delete group.", 403); }
}


export async function getGroupBalances(req: Request, res: Response): Promise<void> {
  const id = uuid.safeParse(req.params.id);
  if (!id.success) { fail(res, "Invalid group ID."); return; }
  try {
    const result = await withUserContext(req.auth!.id, async (tx) => {
      const expenses = await tx.select({ id: groupExpenses.id, paidBy: groupExpenses.paidBy })
        .from(groupExpenses).where(eq(groupExpenses.groupId, id.data));
      if (!expenses.length) return { balances: [], transfers: [] };
      const shares = await tx.select({ expenseId: expenseShares.expenseId, userId: expenseShares.userId, shareMinor: expenseShares.shareMinor, settledAt: expenseShares.settledAt })
        .from(expenseShares).where(inArray(expenseShares.expenseId, expenses.map((expense) => expense.id)));
      const byExpense = new Map<string, typeof shares>();
      for (const share of shares) {
        const rows = byExpense.get(share.expenseId) ?? [];
        rows.push(share); byExpense.set(share.expenseId, rows);
      }
      return calculateGroupSettlement(expenses.map((expense) => ({
        paidBy: expense.paidBy,
        shares: (byExpense.get(expense.id) ?? []).map((share) => ({ userId: share.userId, shareMinor: share.shareMinor.toString(), settledAt: share.settledAt })),
      })));
    });
    res.json({ success: true, data: result });
  } catch (error) { console.error("Group balance calculation:", error); fail(res, "Unable to calculate group balances.", 500); }
}
