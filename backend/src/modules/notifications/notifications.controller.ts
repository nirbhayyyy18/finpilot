import type { Request, Response } from "express";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { withUserContext } from "../../db/with-user-context.js";
import { notifications } from "../../db/schema/index.js";
import { syncUpcomingReminders } from "./reminder.service.js";

export async function listNotifications(req: Request, res: Response): Promise<void> {
  const unreadOnly = req.query.unreadOnly === "true";
  try {
    const data = await withUserContext(req.auth!.id, async (tx) => {
      await syncUpcomingReminders(tx, req.auth!.id);
      return tx
        .select()
        .from(notifications)
        .where(unreadOnly ? and(eq(notifications.userId, req.auth!.id), isNull(notifications.readAt)) : eq(notifications.userId, req.auth!.id))
        .orderBy(desc(notifications.createdAt))
        .limit(100);
    });
    res.json({ success: true, count: data.length, data });
  } catch (error) { console.error(error); res.status(500).json({ success: false, message: "Unable to fetch notifications." }); }
}

export async function getUnreadCount(req: Request, res: Response): Promise<void> {
  try {
    const [row] = await withUserContext(req.auth!.id, async (tx) => {
      await syncUpcomingReminders(tx, req.auth!.id);
      return tx
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(eq(notifications.userId, req.auth!.id), isNull(notifications.readAt)));
    });
    res.json({ success: true, data: { unreadCount: row?.count ?? 0 } });
  } catch (error) { console.error(error); res.status(500).json({ success: false, message: "Unable to fetch unread count." }); }
}

export async function markNotificationRead(req: Request, res: Response): Promise<void> {
  const id = z.string().uuid().safeParse(req.params.id); if (!id.success) { res.status(400).json({ success: false, message: "Invalid notification ID." }); return; }
  try { const [item] = await withUserContext(req.auth!.id, (tx) => tx.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.id, id.data), eq(notifications.userId, req.auth!.id))).returning()); if (!item) { res.status(404).json({ success: false, message: "Notification not found." }); return; } res.json({ success: true, data: item }); }
  catch (error) { console.error(error); res.status(500).json({ success: false, message: "Unable to update notification." }); }
}

export async function markAllNotificationsRead(req: Request, res: Response): Promise<void> {
  try { const updated = await withUserContext(req.auth!.id, (tx) => tx.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, req.auth!.id), isNull(notifications.readAt))).returning({ id: notifications.id })); res.json({ success: true, data: { updatedCount: updated.length } }); }
  catch (error) { console.error(error); res.status(500).json({ success: false, message: "Unable to mark notifications as read." }); }
}

export async function deleteNotification(req: Request, res: Response): Promise<void> {
  const id = z.string().uuid().safeParse(req.params.id); if (!id.success) { res.status(400).json({ success: false, message: "Invalid notification ID." }); return; }
  try { const [item] = await withUserContext(req.auth!.id, (tx) => tx.delete(notifications).where(and(eq(notifications.id, id.data), eq(notifications.userId, req.auth!.id))).returning({ id: notifications.id })); if (!item) { res.status(404).json({ success: false, message: "Notification not found." }); return; } res.json({ success: true, message: "Notification deleted." }); }
  catch (error) { console.error(error); res.status(500).json({ success: false, message: "Unable to delete notification." }); }
}
