# ND AI account and cloud sync setup

The desktop app now contains email one-time-code sign-in, encrypted local session storage, per-account local data isolation, and private cloud sync for chat history and personal memory.

## 1. Create the Supabase project

Create a Supabase project for ND AI. The free tier is sufficient to begin testing. Keep the project owner account private.

## 2. Create the cloud data table

Open the Supabase project SQL Editor and run the complete contents of `supabase-setup.sql`.

The table uses Row Level Security. Each signed-in user can read and change only the row whose `user_id` matches their authenticated Supabase user ID. Do not disable RLS.

## 3. Add the public project settings

In Supabase Project Settings, copy the Project URL and the publishable/anon public key.

Edit `nd-ai/supabase-config.js` in this repository:

- Replace `https://YOUR-PROJECT-REF.supabase.co` with the Project URL.
- Replace `YOUR_SUPABASE_ANON_PUBLIC_KEY` with the publishable/anon public key.

Only the public key belongs in this file. Never place a service-role key, database password, SMTP password, or other secret in the repository or desktop app.

## 4. Configure email sign-in

Enable Email under Authentication providers.

The app expects a six-digit email OTP. Supabase's OTP flow uses the Magic Link / OTP email template; the template must contain `{{ .Token }}`. If email confirmations are enabled, the Confirm sign-up template must also contain `{{ .Token }}`.

Important: Supabase's built-in email sender is for testing only. It only sends to addresses authorized in the project team and has a low sending limit. A public ND AI release needs a custom SMTP sender configured privately in Supabase Authentication email settings. Supabase documents that custom SMTP is supported on the Free plan; the email provider may have its own limits or requirements.

## 5. Build and test

After the project URL and public key are committed, the ND AI Windows build workflow will create a new installer. Test with an email address you control:

1. Open ND AI and enter the email address.
2. Request the login code and enter the six-digit code from the email.
3. Send a chat and save Personal Memory.
4. Close and reopen ND AI; it should restore the account and sync.
5. Sign in to the same account on another device to retrieve its cloud chats and memory.

Use separate test accounts to confirm that one account cannot see another account's data.

## Privacy and security notes

- The app stores the refresh/access session encrypted using Electron's operating-system-backed safe storage where available.
- Cloud records are protected by Supabase Row Level Security policies in the SQL setup.
- Chat history and Personal Memory are synced only after the user signs in.
- Local chats remain on the device when signed out; the app keeps separate local snapshots per account.
- Do not share SMTP credentials or service-role keys in chat, source files, or public GitHub commits.
