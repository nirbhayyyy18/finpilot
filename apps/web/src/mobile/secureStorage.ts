import { Preferences } from "@capacitor/preferences";
import { isNativeCapacitor } from "./platform";

/**
 * Mobile secure storage adapter: uses Capacitor Preferences when running inside an Android APK
 * and falls back to localStorage (APK) or sessionStorage (web).
 */
const REFRESH_KEY = "finpilot_mobile_refresh_token";

export async function saveMobileRefreshToken(token: string): Promise<void> {
  if (typeof window === "undefined") return;
  if (isNativeCapacitor()) {
    try {
      await Preferences.set({ key: REFRESH_KEY, value: token });
    } catch {
      // fallback below
    }
    window.localStorage.setItem(REFRESH_KEY, token);
    return;
  }
  window.sessionStorage.setItem(REFRESH_KEY, token);
}

export async function getMobileRefreshToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (isNativeCapacitor()) {
    try {
      const res = await Preferences.get({ key: REFRESH_KEY });
      if (res.value) return res.value;
    } catch {
      // fallback below
    }
    return window.localStorage.getItem(REFRESH_KEY);
  }
  return window.sessionStorage.getItem(REFRESH_KEY);
}

export async function clearMobileRefreshToken(): Promise<void> {
  if (typeof window === "undefined") return;
  if (isNativeCapacitor()) {
    try {
      await Preferences.remove({ key: REFRESH_KEY });
    } catch {
      // ignore
    }
    window.localStorage.removeItem(REFRESH_KEY);
    return;
  }
  window.sessionStorage.removeItem(REFRESH_KEY);
}
