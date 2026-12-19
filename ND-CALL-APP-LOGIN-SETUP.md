# ND CALL sign-in inside Android and Windows apps

The app code now uses an app-native return path for Android and an embedded OAuth navigation path for the Windows Electron app.

## One-time Supabase redirect allow-list setup

1. Open Supabase Dashboard → Authentication → URL Configuration.
2. In **Redirect URLs**, add this exact entry:
   `ndtools://login-callback`
3. Keep the existing website redirect URLs. Do not replace them.
4. Save the changes.

The Google provider's OAuth redirect URI in Google Cloud must remain the Supabase callback URL shown in Supabase Authentication → Providers → Google. Do not replace that Google callback with the custom `ndtools://` URI; the custom URI is the final return from Supabase to the Android app.

## Expected behavior

- ND TOOLS website: Google sign-in returns to the website as before.
- ND TOOLS Android APK: Google sign-in opens the system in-app browser tab and returns to ND TOOLS through the `ndtools://login-callback` app link.
- ND TOOLS Windows EXE: Google sign-in navigates within the Electron app window; approved Google and Supabase authentication hosts are allowed during sign-in.

## Camera switching

ND CALL now has a **Switch camera** control. On devices with front and rear cameras it requests the other facing mode and replaces the active WebRTC video sender without ending the call. Devices with only one camera cannot switch.

## Testing note

The changes must be tested on a real Android phone and on the Windows installer. OAuth provider configuration, Android camera hardware, and Google sign-in behavior can vary by device. Do not assume a build is successful until the latest GitHub Actions run completes successfully.
