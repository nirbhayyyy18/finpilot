"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Bell, BellRing, Check, CheckCheck, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateShort } from "@/lib/money";
import {
  dispatchDeviceNotification,
  getDeviceNotificationPermission,
  getDeviceNotificationPermissionAsync,
  isDeviceNotificationOptedIn,
  requestDeviceNotificationPermission,
  type DeviceNotifPermission,
} from "@/mobile/push";

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [devicePerm, setDevicePerm] = useState<DeviceNotifPermission>("default");
  const [optedIn, setOptedIn] = useState(false);
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);
  const announcedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setDevicePerm(getDeviceNotificationPermission());
    setOptedIn(isDeviceNotificationOptedIn());
    void getDeviceNotificationPermissionAsync().then((perm) => setDevicePerm(perm));
  }, []);

  const notifQ = useQuery({
    queryKey: ["notifications", filter],
    queryFn: () =>
      apiFetch<{ data: NotificationRow[] }>(
        filter === "unread" ? "/api/notifications?unreadOnly=true" : "/api/notifications",
      ),
  });

  useEffect(() => {
    if (!optedIn || devicePerm !== "granted") return;
    const unread = (notifQ.data?.data ?? []).filter((n) => !n.readAt);
    for (const item of unread.slice(0, 3)) {
      if (announcedIdsRef.current.has(item.id)) continue;
      announcedIdsRef.current.add(item.id);
      void dispatchDeviceNotification(`FinPilot: ${item.title}`, item.body);
    }
  }, [notifQ.data, optedIn, devicePerm]);

  const handleEnableDeviceAlerts = async () => {
    const { status: next, error } = await requestDeviceNotificationPermission();
    setDevicePerm(next);
    if (next === "granted") {
      setOptedIn(true);
      const sent = await dispatchDeviceNotification(
        "FinPilot Alerts Enabled",
        "You will now receive budget threshold, bill, and anomaly alerts on this device.",
      );
      setDeviceNotice(
        sent
          ? "Device notifications enabled! Check your phone notification bar."
          : "Permission granted, but your browser could not display a notification here. Try installing the App or APK.",
      );
    } else if (next === "denied") {
      setDeviceNotice(
        error ||
          "Notifications are blocked in your Android/browser app settings. Enable notification permission for FinPilot in Settings.",
      );
    } else {
      setDeviceNotice("This browser does not support web notifications. Open in Chrome or download the Android APK.");
    }
  };

  const handleSendTestAlert = async () => {
    const sent = await dispatchDeviceNotification(
      "FinPilot Test Alert",
      "Your mobile/device alerts are active and working properly.",
    );
    setDeviceNotice(
      sent
        ? "Test notification sent to your device!"
        : "Enable device permission first to receive notifications.",
    );
  };

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/notifications/${id}/read`, { method: "PATCH" }),
    onSuccess: invalidateAll,
  });

  const markAllRead = useMutation({
    mutationFn: () => apiFetch("/api/notifications/read-all", { method: "PATCH" }),
    onSuccess: invalidateAll,
  });

  const removeNotif = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/notifications/${id}`, { method: "DELETE" }),
    onSuccess: invalidateAll,
  });

  const items = notifQ.data?.data ?? [];

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 border border-indigo-500/25 text-indigo-500 dark:text-indigo-400">
              <Bell className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
              <p className="text-sm text-[var(--text-muted)]">
                Budget threshold alerts, goal milestones, anomaly flags, and recurring reminders.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={filter === "all" ? "primary" : "secondary"}
              onClick={() => setFilter("all")}
            >
              All
            </Button>
            <Button
              size="sm"
              variant={filter === "unread" ? "primary" : "secondary"}
              onClick={() => setFilter("unread")}
            >
              Unread
            </Button>
            <Button variant="secondary" size="sm" onClick={() => markAllRead.mutate()} disabled={markAllRead.isPending}>
              <CheckCheck className="h-4 w-4" /> Mark All Read
            </Button>
          </div>
        </div>

        <Card className="flex flex-wrap items-center justify-between gap-3 border-indigo-500/25 bg-indigo-500/[0.06]">
          <div className="flex items-center gap-3">
            <BellRing className="h-5 w-5 text-indigo-500 dark:text-indigo-400 shrink-0" />
            <div>
              <div className="text-sm font-semibold">Phone &amp; Browser Alerts</div>
              <p className="text-xs text-[var(--text-muted)]">
                {devicePerm === "granted" && optedIn
                  ? "Device notifications are active for new unread FinPilot alerts."
                  : "Turn on OS notifications to get alerts directly on your Android phone or desktop."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {devicePerm === "granted" && optedIn ? (
              <Button size="sm" variant="secondary" onClick={() => void handleSendTestAlert()}>
                Send Test Alert
              </Button>
            ) : (
              <Button size="sm" onClick={() => void handleEnableDeviceAlerts()}>
                Enable Phone Alerts
              </Button>
            )}
          </div>
        </Card>

        {deviceNotice ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-600 dark:text-emerald-200">
            {deviceNotice}
          </div>
        ) : null}

        {notifQ.isError ? (
          <Card className="border-rose-500/30 bg-rose-500/10 flex items-center gap-2 text-sm text-rose-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{notifQ.error instanceof Error ? notifQ.error.message : "Failed to load notifications."}</span>
          </Card>
        ) : notifQ.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="All caught up"
            description="No notifications match this view. FinPilot alerts you when budgets cross 50/80/100%, goals hit milestones, or anomalies appear."
          />
        ) : (
          <Card className="divide-y divide-[var(--border)] p-0 overflow-hidden">
            {items.map((n) => {
              const isRead = Boolean(n.readAt);
              const kindLabel = (n.type || "alert").replace(/_/g, " ");
              const variant =
                n.type?.includes("anomaly") || n.type?.includes("exceeded")
                  ? "expense"
                  : n.type?.includes("budget")
                    ? "warning"
                    : n.type?.includes("goal")
                      ? "income"
                      : "info";

              return (
                <div
                  key={n.id}
                  className={`flex flex-wrap items-start justify-between gap-3 p-4 transition ${
                    isRead ? "opacity-75" : "bg-indigo-500/[0.06]"
                  }`}
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={variant}>{kindLabel}</Badge>
                      {!isRead ? <span className="h-2 w-2 rounded-full bg-indigo-400" /> : null}
                      <span className="text-xs text-[var(--text-muted)]">{formatDateShort(n.createdAt)}</span>
                    </div>
                    <div className="font-semibold text-sm">{n.title}</div>
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">{n.body}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {!isRead ? (
                      <Button size="sm" variant="ghost" onClick={() => markRead.mutate(n.id)} title="Mark read">
                        <Check className="h-4 w-4 text-emerald-500 dark:text-emerald-400" />
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => removeNotif.mutate(n.id)} title="Delete">
                      <Trash2 className="h-4 w-4 text-rose-500 dark:text-rose-400" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </div>
    </AppShell>
  );
}
