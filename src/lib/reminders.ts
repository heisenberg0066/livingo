import { LocalNotifications } from "@capacitor/local-notifications";
import { nextReminderInstant } from "../../shared/time.ts";
import type { PublicMember } from "../../shared/types.ts";
import { isNativeApp } from "./native.ts";

export async function syncNativeReminder(me: PublicMember, scheduleToday: boolean, body: string): Promise<void> {
  if (!isNativeApp()) return;
  const current = await LocalNotifications.checkPermissions();
  await LocalNotifications.cancel({ notifications: [{ id: 19 }] });
  if (!scheduleToday || current.display !== "granted") return;
  const when = nextReminderInstant(me.timezone, me.reminderHour, me.reminderMinute, new Date(), false);
  await LocalNotifications.schedule({
    notifications: [
      {
        id: 19,
        title: "Livingo",
        body,
        schedule: { at: when, allowWhileIdle: true },
      },
    ],
  });
}

export async function enableNativeReminders(me: PublicMember, scheduleToday: boolean, body: string): Promise<void> {
  if (!isNativeApp()) return;
  const perm = await LocalNotifications.requestPermissions();
  if (perm.display !== "granted") {
    throw new Error("Android notifications are blocked. Allow them in system settings, then try again.");
  }
  await syncNativeReminder(me, scheduleToday, body);
}
