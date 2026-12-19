/**
 * Optional biometric unlock hook when running inside Capacitor Android.
 */
export async function promptBiometricUnlock(): Promise<boolean> {
  if (typeof window === "undefined") return true;
  const plugins = (window as unknown as {
    Capacitor?: {
      Plugins?: {
        BiometricAuth?: { checkBiometry?: () => Promise<{ isAvailable: boolean }>; authenticate?: (o: { reason: string }) => Promise<void> };
      };
    };
  }).Capacitor?.Plugins;

  if (!plugins?.BiometricAuth?.checkBiometry || !plugins.BiometricAuth.authenticate) {
    return true;
  }

  try {
    const status = await plugins.BiometricAuth.checkBiometry();
    if (!status.isAvailable) return true;
    await plugins.BiometricAuth.authenticate({ reason: "Unlock FinPilot" });
    return true;
  } catch {
    return false;
  }
}
