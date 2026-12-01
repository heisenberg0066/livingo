// Deploy from the repo root so the shared imports are bundled:
//   supabase functions deploy notify --no-verify-jwt
// POST requires the x-livingo-webhook secret. GET returns only the public VAPID key.
// Secrets: WEBHOOK_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// Optional: FCM_SERVICE_ACCOUNT (the Firebase service-account JSON, one line).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { handleNotify, type NotifyDb, type NotifyMember, type NotifyPayload, type NotifySub, type NotifyWord } from "./logic.ts";
import type { PulseStreak } from "../../../shared/notifyText.ts";
import type { Language } from "../../../shared/types.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-livingo-webhook",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function asLanguage(value: unknown): Language {
  return value === "fr" ? "fr" : "sv";
}

function mapMember(row: Record<string, unknown>): NotifyMember {
  return {
    id: String(row.id),
    pairId: String(row.pair_id),
    displayName: String(row.display_name ?? "Your friend"),
    teaches: asLanguage(row.teaches),
    timezone: String(row.timezone ?? "UTC"),
    reminderHour: Number(row.reminder_hour ?? 20),
    reminderMinute: Number(row.reminder_minute ?? 0),
  };
}

function mapWord(row: Record<string, unknown>): NotifyWord {
  return {
    id: String(row.id),
    pairId: String(row.pair_id),
    streakId: String(row.streak_id),
    authorId: String(row.author_id),
    language: asLanguage(row.language),
    localDate: String(row.local_date).slice(0, 10),
    replyText: String(row.reply_text ?? ""),
    replyAuthorId: row.reply_author_id ? String(row.reply_author_id) : null,
  };
}

function mapStreak(row: Record<string, unknown>): PulseStreak {
  return {
    id: String(row.id),
    startDate: String(row.start_date).slice(0, 10),
    starterId: String(row.starter_id ?? row.created_by ?? ""),
    createdBy: String(row.created_by ?? ""),
    dailyLimit: Number(row.daily_limit ?? 1),
  };
}

function database(admin: SupabaseClient): NotifyDb {
  return {
    async pairMembers(pairId) {
      const { data, error } = await admin.from("members").select("id, pair_id, display_name, teaches, timezone, reminder_hour, reminder_minute").eq("pair_id", pairId);
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapMember(row as Record<string, unknown>));
    },
    async allMembers() {
      const { data, error } = await admin.from("members").select("id, pair_id, display_name, teaches, timezone, reminder_hour, reminder_minute");
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapMember(row as Record<string, unknown>));
    },
    async streaks(pairId) {
      const { data, error } = await admin.from("streaks").select("id, start_date, starter_id, created_by, daily_limit").eq("pair_id", pairId);
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapStreak(row as Record<string, unknown>));
    },
    async words(pairId) {
      const { data, error } = await admin.from("words").select("id, pair_id, streak_id, author_id, language, local_date, reply_text, reply_author_id").eq("pair_id", pairId);
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => mapWord(row as Record<string, unknown>));
    },
    async subscriptions(memberIds) {
      if (memberIds.length === 0) return [];
      const { data, error } = await admin.from("push_subscriptions").select("member_id, endpoint, p256dh, auth, platform").in("member_id", memberIds);
      if (error) throw new Error(error.message);
      return (data ?? []).map((row) => {
        const record = row as Record<string, unknown>;
        return {
          memberId: String(record.member_id),
          endpoint: String(record.endpoint),
          p256dh: String(record.p256dh),
          auth: String(record.auth),
          platform: record.platform === "fcm" ? "fcm" : "web",
        } satisfies NotifySub;
      });
    },
    async wasReminded(memberId, date) {
      const { data, error } = await admin.from("reminder_log").select("member_id").eq("member_id", memberId).eq("local_date", date).maybeSingle();
      if (error) throw new Error(error.message);
      return Boolean(data);
    },
    async markReminded(memberId, date) {
      const { error } = await admin.from("reminder_log").upsert({ member_id: memberId, local_date: date }, { onConflict: "member_id,local_date" });
      if (error) throw new Error(error.message);
    },
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function fcmAccessToken(account: { client_email: string; private_key: string }): Promise<string> {
  const header = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const now = Math.floor(Date.now() / 1000);
  const claim = bytesToBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: account.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const unsigned = `${header}.${claim}`;
  const pem = account.private_key.replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s/g, "");
  const binary = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", binary, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const jwt = `${unsigned}.${bytesToBase64Url(signature)}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  const token = (await response.json()) as { access_token?: string };
  if (!token.access_token) throw new Error("Firebase did not return an access token.");
  return token.access_token;
}

async function sendFcm(token: string, payload: NotifyPayload): Promise<void> {
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw) return;
  const account = JSON.parse(raw) as { project_id: string; client_email: string; private_key: string };
  const access = await fcmAccessToken(account);
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: payload.title, body: payload.body },
        data: { title: payload.title, body: payload.body, url: payload.url, tag: payload.tag },
      },
    }),
  });
  if (!response.ok) throw new Error(await response.text());
}

function deliver(admin: SupabaseClient): (sub: NotifySub, payload: NotifyPayload) => Promise<void> {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
  if (publicKey && privateKey) {
    webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:livingo@localhost", publicKey, privateKey);
  }
  return async (sub, payload) => {
    if (sub.platform === "fcm") {
      await sendFcm(sub.endpoint, payload);
      return;
    }
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(payload),
      );
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await admin.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        return;
      }
      throw error;
    }
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method === "GET") return json({ publicKey: Deno.env.get("VAPID_PUBLIC_KEY") ?? "" });
  const secret = Deno.env.get("WEBHOOK_SECRET");
  if (!secret || request.headers.get("x-livingo-webhook") !== secret) return new Response("unauthorized", { status: 401, headers: cors });
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ error: "missing supabase env" }, 500);
  try {
    const body = (await request.json()) as { type?: string; table?: string; record?: Record<string, unknown> | null; old_record?: Record<string, unknown> | null };
    const admin = createClient(url, key);
    const result = await handleNotify(body, database(admin), deliver(admin), new Date());
    return json(result, result.status);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "notify failed" }, 500);
  }
});
