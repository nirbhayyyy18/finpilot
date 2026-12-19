export function isNativeCapacitor(): boolean {
  if (typeof window === "undefined") return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function getClientHeader(): Record<string, string> {
  return isNativeCapacitor() ? { "X-Client": "mobile" } : {};
}
