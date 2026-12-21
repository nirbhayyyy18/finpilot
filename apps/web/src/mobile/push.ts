/**
 * Device & push notification helpers for both Capacitor Android APKs and Mobile/Desktop Web PWAs.
 * Note: Chrome on Android requires ServiceWorkerRegistration.showNotification() rather than `new Notification()`.
 */

export type DeviceNotifPermission = "granted" | "denied" | "default" | "unsupported";

const STORAGE_KEY = "finpilot_device_notifs";

interface CapacitorNotificationPlugins {
  LocalNotifications?: {
    checkPermissions?: () => Promise<{ display: string }>;
    requestPermissions?: () => Promise<{ display: string }>;
    schedule?: (opts: {
      notifications: Array<{ id: number; title: string; body: string; schedule?: { at: Date } }>;
    }) => Promise<void>;
  };
  PushNotifications?: {
    requestPermissions?: () => Promise<{ receive: string }>;
    register?: () => Promise<void>;
    addListener?: (event: string, cb: (payload: { value?: string }) => void) => void;
  };
}

function getCapacitorPlugins(): CapacitorNotificationPlugins | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { Capacitor?: { Plugins?: CapacitorNotificationPlugins } }).Capacitor?.Plugins;
}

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
  if (getCapacitorPlugins()?.LocalNotifications) return "default";
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestDeviceNotificationPermission(): Promise<DeviceNotifPermission> {
  if (typeof window === "undefined") return "unsupported";

  const plugins = getCapacitorPlugins();
  if (plugins?.LocalNotifications?.requestPermissions) {
    const res = await plugins.LocalNotifications.requestPermissions();
    const granted = res.display === "granted";
    if (granted) window.localStorage.setItem(STORAGE_KEY, "1");
    return granted ? "granted" : "denied";
  }

  if (!("Notification" in window)) return "unsupported";
  await getServiceWorkerRegistration();
  const perm = await Notification.requestPermission();
  if (perm === "granted") {
    window.localStorage.setItem(STORAGE_KEY, "1");
  }
  return perm;
}

export async function dispatchDeviceNotification(title: string, body: string): Promise<boolean> {
  if (typeof window === "undefined") return false;

  const plugins = getCapacitorPlugins();
  if (plugins?.LocalNotifications?.schedule) {
    try {
      await plugins.LocalNotifications.schedule({
        notifications: [
          {
            id: Math.floor(Date.now() % 2_000_000_000),
            title,
            body,
          },
        ],
      });
      return true;
    } catch {
      // Fall back to Service Worker / Web Notification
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
        // Fall back to window Notification on desktop if SW showNotification failed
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
  const push = getCapacitorPlugins()?.PushNotifications;
  if (!push?.requestPermissions || !push.register) return;

  const perm = await push.requestPermissions();
  if (perm.receive !== "granted") return;

  push.addListener?.("registration", (tokenPayload) => {
    if (tokenPayload?.value) onToken(tokenPayload.value);
  });
  await push.register();
}
