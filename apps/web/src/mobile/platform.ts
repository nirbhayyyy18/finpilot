import { Capacitor } from "@capacitor/core";

export function isNativeCapacitor(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getClientHeader(): Record<string, string> {
  return isNativeCapacitor() ? { "X-Client": "mobile" } : {};
}
