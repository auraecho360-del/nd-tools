# ND CALL Push Notifications — one-time server setup

The Worker endpoint is deployed from `worker/src/index.js`. It requires two Cloudflare Worker secrets before it can send Android FCM notifications.

## Add the secrets to the existing `nd-tools` Cloudflare Worker

1. Open Cloudflare Dashboard → Workers & Pages → `nd-tools` → Settings → Variables and Secrets.
2. Add a secret named `SUPABASE_SERVICE_ROLE_KEY`. Copy the current Supabase secret/service-role key from the ND CALL Supabase project's API Keys page. Do not use the publishable key.
3. Add a secret named `FIREBASE_SERVICE_ACCOUNT_JSON`. In Firebase project `nd-call-10424`, open Project settings → Service accounts → Generate new private key. Open the downloaded JSON locally and paste its complete contents into the Cloudflare secret value. Never commit this JSON to GitHub or send it in chat.
4. Save the secrets and redeploy the Worker if Cloudflare requests it.

The Firebase service account must belong to project `nd-call-10424` and have permission to send Firebase Cloud Messaging messages. Enable the Firebase Cloud Messaging API for the Google Cloud project if it is not already enabled.

## What this first version does

- Sends an Android push notification for a new ND CALL chat message.
- Sends an Android incoming-call alert for calls started from an existing conversation.
- Checks the caller's Supabase login and verifies conversation membership before sending.
- Keeps the Supabase service-role key and Firebase private key on the Worker, not in website JavaScript.

## Important limitations

This is a push-alert foundation, not a complete lock-screen calling service. A notification can alert the Android device and open ND CALL when tapped, but the current PeerJS one-to-one call flow still needs a native incoming-call screen, durable call-invitation signalling, and real-device testing before a call can be answered reliably when the app was fully closed or Android suspended it.

Browser push (service worker + VAPID) and Windows EXE background/tray notifications are not included in this Android FCM step. Do not describe all-platform background calling as complete until those are implemented and tested.
