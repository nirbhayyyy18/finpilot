/**
 * Push notification registration helper for Capacitor Android builds.
 */
export async function registerPushNotifications(onToken: (token: string) => void): Promise<void> {
  if (typeof window === "undefined") return;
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
