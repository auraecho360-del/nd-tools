# ND CALL Push Notifications

ND CALL uses Firebase Cloud Messaging (FCM) for Android and Web Push, with Electron native notifications for Windows. The app code can register each signed-in device, but delivery still depends on the server credentials, Supabase table, and the user's notification permissions.

## One-time server configuration

On the existing Cloudflare Worker named `nd-tools`, confirm these secrets exist:
- `SUPABASE_SERVICE_ROLE_KEY`: current Supabase service-role/secret key for the ND CALL project.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: complete Firebase service-account JSON from project `nd-call-10424`.

Keep both values in Cloudflare secrets only. Never commit or send either secret in chat. The Firebase service account must be allowed to send Firebase Cloud Messaging messages.

## Supabase device-token table

Run `supabase/nd-call-device-tokens.sql` once in the ND CALL Supabase SQL Editor if the `nd_device_tokens` table does not already exist. It stores each signed-in user's Android or Web Push token. The Worker verifies conversation membership before sending.

## What the current implementation covers

- Android: FCM push alerts in the background; local notifications when the app is open; separate incoming-call and message channels.
- Web: Firebase Web Push through `firebase-messaging-sw.js`; notification click opens ND CALL.
- Windows EXE: Electron desktop notifications while the app is running, plus a Web Push registration attempt through the embedded Chromium browser.
- Active ND CALL page: incoming PeerJS calls play a repeating ringtone while the incoming-call prompt is waiting; message alerts play a short tone.
- Call and message alerts use different notification labels and urgency settings.

## Important limitations

A push notification is an alert, not a guaranteed live call connection. When the app/browser is fully closed, the OS may show the incoming-call notification but the current PeerJS call flow still needs a native incoming-call screen, persistent signalling, and real-device testing to support reliable answering from the lock screen. Browser and Windows notification sounds are controlled by OS/browser notification settings. Continuous ringing while an app is suspended or fully closed is not guaranteed by ordinary push notifications. Do not describe that as complete until a native call-notification/foreground-service implementation has been added and tested on real devices.
