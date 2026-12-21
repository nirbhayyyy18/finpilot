import { LocalNotifications } from "@capacitor/local-notifications";
import { isNativeCapacitor } from "./platform";

/**
 * Device & push notification helpers for both Capacitor Android APKs and Mobile/Desktop Web PWAs.
 * Chrome on Android requires ServiceWorkerRegistration.showNotification() rather than `new Notification()`.
 */

export type DeviceNotifPermission = "granted" | "denied" | "default" | "unsupported";

const STORAGE_KEY = "finpilot_device_notifs";
const ANDROID_CHANNEL_ID = "finpilot-alerts";

async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    return reg;
  } catch {
    return null;
  }
}

export function isDeviceNotificationOptedIn(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(STORAGE_KEY) === "1";
}

export function getDeviceNotificationPermission(): DeviceNotifPermission {
  if (typeof window === "undefined") return "unsupported";
  if (isNativeCapacitor()) return isDeviceNotificationOptedIn() ? "granted" : "default";
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function getDeviceNotificationPermissionAsync(): Promise<DeviceNotifPermission> {
  if (typeof window === "undefined") return "unsupported";
  if (isNativeCapacitor()) {
    try {
      const status = await LocalNotifications.checkPermissions();
      if (status.display === "granted") return "granted";
      if (status.display === "denied") return "denied";
      return "default";
    } catch {
      return "default";
    }
  }
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestDeviceNotificationPermission(): Promise<{
  status: DeviceNotifPermission;
  error?: string;
}> {
  if (typeof window === "undefined") return { status: "unsupported" };

  if (isNativeCapacitor()) {
    try {
      const res = await LocalNotifications.requestPermissions();
      const granted = res.display === "granted";
      if (granted) {
        window.localStorage.setItem(STORAGE_KEY, "1");
        try {
          await LocalNotifications.createChannel({
            id: ANDROID_CHANNEL_ID,
            name: "FinPilot Alerts",
            description: "Budget limits, recurring bills, and spending anomalies",
            importance: 5,
            visibility: 1,
          });
        } catch {
          // Ignore if channel already exists
        }
      }
      return { status: granted ? "granted" : "denied" };
    } catch (err) {
      return {
        status: "denied",
        error: err instanceof Error ? err.message : "Could not request Android notification permission.",
      };
    }
  }

  if (!("Notification" in window)) return { status: "unsupported" };
  await getServiceWorkerRegistration();
  const perm = await Notification.requestPermission();
  if (perm === "granted") {
    window.localStorage.setItem(STORAGE_KEY, "1");
  }
  return { status: perm };
}

export async function dispatchDeviceNotification(title: string, body: string): Promise<boolean> {
  if (typeof window === "undefined") return false;

  if (isNativeCapacitor()) {
    try {
      try {
        await LocalNotifications.createChannel({
          id: ANDROID_CHANNEL_ID,
          name: "FinPilot Alerts",
          importance: 5,
          visibility: 1,
        });
      } catch {
        // Ignore if channel already exists
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id: Math.floor(1 + (Date.now() % 2_000_000_000)),
            title,
            body,
            channelId: ANDROID_CHANNEL_ID,
            schedule: { at: new Date(Date.now() + 250) },
          },
        ],
      });
      return true;
    } catch {
      return false;
    }
  }

  if ("Notification" in window && Notification.permission === "granted") {
    const reg = await getServiceWorkerRegistration();
    if (reg?.showNotification) {
      try {
        await reg.showNotification(title, {
          body,
          icon: "/icon.svg",
          badge: "/icon.svg",
          tag: `finpilot-${Date.now()}`,
          data: { url: "/notifications" },
        });
        return true;
      } catch {
        // Fall back to window Notification on desktop
      }
    }

    try {
      new Notification(title, { body, icon: "/icon.svg" });
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

export async function registerPushNotifications(onToken: (token: string) => void): Promise<void> {
  if (typeof window === "undefined" || !isNativeCapacitor()) return;
  const plugins = (window as unknown as {
    Capacitor?: {
      Plugins?: {
        PushNotifications?: {
          requestPermissions?: () => Promise<{ receive: string }>;
          register?: () => Promise<void>;
          addListener?: (event: string, cb: (payload: { value?: string }) => void) => void;
        };
      };
    };
  }).Capacitor?.Plugins;

  const push = plugins?.PushNotifications;
  if (!push?.requestPermissions || !push.register) return;

  const perm = await push.requestPermissions();
  if (perm.receive !== "granted") return;

  push.addListener?.("registration", (tokenPayload) => {
    if (tokenPayload?.value) onToken(tokenPayload.value);
  });
  await push.register();
}
