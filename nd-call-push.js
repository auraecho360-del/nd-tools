import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Capacitor } from "https://esm.sh/@capacitor/core@7";
import { PushNotifications } from "https://esm.sh/@capacitor/push-notifications@7?deps=@capacitor/core@7";

const SUPABASE_URL = "https://uphuqwvhnocdjgadwuxt.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mbiE6GAxAPqosTHeqn5Fhw_Xlkh0K2y";
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const statusNode = () => document.getElementById("pushStatus");
let pushSetupStarted = false;

function status(message) {
  const node = statusNode();
  if (node) node.textContent = message;
}

async function saveToken(token) {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session?.user) {
    status("Sign in to enable this device's notifications.");
    return;
  }
  const { error } = await supabase.from("nd_device_tokens").upsert({
    user_id: session.user.id,
    token,
    platform: "android",
    updated_at: new Date().toISOString()
  }, { onConflict: "token" });
  if (error) {
    status("Notifications need the device-token SQL setup in Supabase: " + error.message);
    return;
  }
  status("This ND TOOLS device is registered for push notifications.");
}

async function setupNativePush() {
  if (!Capacitor.isNativePlatform() || pushSetupStarted) return;
  pushSetupStarted = true;
  try {
    await PushNotifications.createChannel({
      id: "nd_call_calls",
      name: "ND CALL alerts",
      description: "Incoming ND CALL and message notifications",
      importance: 5,
      visibility: 1,
      sound: "default",
      vibration: true
    }).catch(() => {});
    let permission = await PushNotifications.checkPermissions();
    if (permission.receive !== "granted") {
      permission = await PushNotifications.requestPermissions();
    }
    if (permission.receive !== "granted") {
      status("Allow notifications in Android settings to receive ND CALL alerts.");
      return;
    }

    await PushNotifications.addListener("registration", async token => {
      await saveToken(token.value);
    });
    await PushNotifications.addListener("registrationError", error => {
      status("Push registration failed: " + (error?.error || "Unknown error"));
    });
    await PushNotifications.addListener("pushNotificationReceived", notification => {
      status(notification?.title ? "Notification: " + notification.title : "New ND CALL notification received.");
    });
    await PushNotifications.addListener("pushNotificationActionPerformed", action => {
      const data = action?.notification?.data || {};
      const target = new URL(window.location.href);
      target.searchParams.set("incoming", "1");
      if (typeof data.conversation_id === "string") target.searchParams.set("conversation", data.conversation_id);
      if (typeof data.caller_id === "string" && data.caller_id) target.searchParams.set("from", data.caller_id);
      window.location.href = target.toString();
    });
    await PushNotifications.register();
    status("Setting up ND CALL notifications…");
  } catch (error) {
    status("Could not enable Android notifications: " + (error?.message || String(error)));
  }
}

async function waitForAuthAndSetup() {
  if (!Capacitor.isNativePlatform()) return;
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user) {
    await setupNativePush();
    return;
  }
  supabase.auth.onAuthStateChange((_event, nextSession) => {
    if (nextSession?.user) setupNativePush();
  });
}

waitForAuthAndSetup();
