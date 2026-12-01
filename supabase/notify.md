# Livingo notifications

The live database change is [`migrations/004_notify.sql`](migrations/004_notify.sql). It adds `push_subscriptions.platform` and a new `reminder_log` table. It does not update pairs, members, streaks, words, attachments, or srs_states. Run that file in the Supabase SQL editor. Do not re-run `schema.sql` on the live project.

The key values live outside the repo. Copy them from the `vapid.json` file delivered with this build.

## 1. Deploy the function

From the repo root, with the Supabase CLI logged in:

```bash
supabase link --project-ref idkohsjuodthnjqadagh
supabase functions deploy notify --no-verify-jwt
```

`--no-verify-jwt` is required. The database webhook and the evening cron are not a signed-in user. POST is still rejected without the webhook secret.

## 2. Function secrets

Project Settings → Edge Functions → Secrets. Add:

| Name | Value |
| --- | --- |
| `WEBHOOK_SECRET` | `webhookSecret` from `vapid.json` |
| `VAPID_PUBLIC_KEY` | `publicKey` from `vapid.json` |
| `VAPID_PRIVATE_KEY` | `privateKey` from `vapid.json` |
| `VAPID_SUBJECT` | `mailto:livingo@localhost` |
| `FCM_SERVICE_ACCOUNT` | Only after the Firebase steps below. The service-account JSON as one line. |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are already provided inside the function. Do not paste the service-role key into the app.

## 3. Database webhook

Database → Webhooks → Create hook.

- Name: `livingo-words`
- Table: `public.words`
- Events: Insert and Update
- Type: HTTP Request
- Method: POST
- URL: `https://idkohsjuodthnjqadagh.supabase.co/functions/v1/notify`
- Header: `x-livingo-webhook` = the same `WEBHOOK_SECRET`
- Header: `Content-Type` = `application/json`

A post notifies the other person. A first reply notifies the poster. Later edits of the reply do not send another alert.

## 4. Evening reminder

Database → Extensions: enable `pg_cron` and `pg_net`.

Project Settings → Vault, or the SQL editor, create two secrets:

- `livingo_function_url` = `https://idkohsjuodthnjqadagh.supabase.co/functions/v1/notify`
- `livingo_webhook_secret` = the same `WEBHOOK_SECRET`

Then run [`cron/evening.sql`](cron/evening.sql). It checks every 15 minutes and sends only when that person's local time has reached their reminder (default 20:00) and their post or reply is still open. Android phones are skipped here, because the app already schedules a local notification. That avoids two evening alerts on the same phone.

## 5. iPhone

Open the GitHub Pages app from the Home Screen so the service worker updates to `livingo-v3`. iOS 16.4 or newer. Then Pair → Turn on notifications. The permission prompt has to come from that tap.

## 6. Android instant alerts need Firebase

The Capacitor WebView cannot subscribe to Web Push. The evening reminder on Android is a local notification and works in this APK. An alert the moment the other person posts needs Firebase Cloud Messaging, which is free on the Spark plan.

1. In the Firebase console, create a project. Google Analytics is optional.
2. Add an Android app with package name `app.livingo.pair`.
3. Download `google-services.json` and place it at `android/app/google-services.json`.
4. Project settings → Service accounts → Generate new private key.
5. Put that JSON in the function secret `FCM_SERVICE_ACCOUNT`.
6. Rebuild and reinstall the APK. The plugin is already in the project. Without `google-services.json` at build time, registration has nothing to talk to.

## 7. Signing

This build is `app.livingo.pair` versionCode 2. It is signed with a new Android debug key. It will not install over the November 19 app. Android will refuse the update until the original debug keystore is used, or the installed app is removed first. Removing it signs that phone out.
