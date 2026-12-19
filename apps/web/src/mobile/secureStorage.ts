/**
 * Mobile secure storage adapter: uses Capacitor Preferences/Keystore plugin when running
 * inside an Android APK and falls back to sessionStorage on web browsers.
 */
const REFRESH_KEY = "finpilot_mobile_refresh_token";

export async function saveMobileRefreshToken(token: string): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const capPlugins = (window as unknown as { Capacitor?: { Plugins?: { Preferences?: { set: (o: { key: string; value: string }) => Promise<void> } } } }).Capacitor?.Plugins;
    if (capPlugins?.Preferences) {
      await capPlugins.Preferences.set({ key: REFRESH_KEY, value: token });
      return;
    }
  } catch {
    // fallback below
  }
  window.sessionStorage.setItem(REFRESH_KEY, token);
}

export async function getMobileRefreshToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    const capPlugins = (window as unknown as { Capacitor?: { Plugins?: { Preferences?: { get: (o: { key: string }) => Promise<{ value?: string | null }> } } } }).Capacitor?.Plugins;
    if (capPlugins?.Preferences) {
      const res = await capPlugins.Preferences.get({ key: REFRESH_KEY });
      return res.value ?? null;
    }
  } catch {
    // fallback below
  }
  return window.sessionStorage.getItem(REFRESH_KEY);
}

export async function clearMobileRefreshToken(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    const capPlugins = (window as unknown as { Capacitor?: { Plugins?: { Preferences?: { remove: (o: { key: string }) => Promise<void> } } } }).Capacitor?.Plugins;
    if (capPlugins?.Preferences) {
      await capPlugins.Preferences.remove({ key: REFRESH_KEY });
    }
  } catch {
    // ignore
  }
  window.sessionStorage.removeItem(REFRESH_KEY);
}
