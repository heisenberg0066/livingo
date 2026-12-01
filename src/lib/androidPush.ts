import type { PushSubscriptionJSON } from "../../shared/types.ts";
import { isNativeApp } from "./native.ts";

export async function registerAndroidPush(save: (subscription: PushSubscriptionJSON) => Promise<void>): Promise<void> {
  if (!isNativeApp()) return;
  const { PushNotifications } = await import("@capacitor/push-notifications");
  await PushNotifications.removeAllListeners();
  const perm = await PushNotifications.requestPermissions();
  if (perm.receive !== "granted") {
    throw new Error("Android notifications are blocked. Allow them in system settings, then try again.");
  }
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error("This Android build has no Firebase project yet, so instant alerts wait until that is connected. The evening reminder on this phone is still set."));
    }, 4000);
    void PushNotifications.addListener("registration", (token) => {
      window.clearTimeout(timer);
      void save({ endpoint: token.value, keys: { p256dh: "fcm", auth: "fcm" }, platform: "fcm" }).then(resolve, reject);
    });
    void PushNotifications.addListener("registrationError", (error) => {
      window.clearTimeout(timer);
      reject(new Error(error.error || "Firebase isn't connected on this build yet. The evening reminder on this phone is still set."));
    });
    void PushNotifications.register().catch((error: unknown) => {
      window.clearTimeout(timer);
      reject(error instanceof Error ? error : new Error("Firebase isn't connected on this build yet."));
    });
  });
}

export async function refreshAndroidPush(save: (subscription: PushSubscriptionJSON) => Promise<void>): Promise<void> {
  if (!isNativeApp()) return;
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const perm = await PushNotifications.checkPermissions();
  if (perm.receive !== "granted") return;
  await PushNotifications.removeAllListeners();
  await PushNotifications.addListener("registration", (token) => {
    void save({ endpoint: token.value, keys: { p256dh: "fcm", auth: "fcm" }, platform: "fcm" });
  });
  await PushNotifications.register();
}
