import { Capacitor } from "@capacitor/core";

export const IS_MOBILE_BUILD = process.env.NEXT_PUBLIC_APP_MODE === "mobile";

export function isNativeCapacitor(): boolean {
  if (IS_MOBILE_BUILD) return true;
  if (typeof window === "undefined") return false;
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // ignore
  }
  const win = window as unknown as {
    androidBridge?: unknown;
    webkit?: { messageHandlers?: { bridge?: unknown } };
  };
  return Boolean(win.androidBridge || win.webkit?.messageHandlers?.bridge);
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(window.matchMedia?.("(display-mode: standalone)").matches || nav.standalone === true);
}

export function getClientHeader(): Record<string, string> {
  return isNativeCapacitor() ? { "X-Client": "mobile" } : {};
}
