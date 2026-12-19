import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Capacitor } from "https://esm.sh/@capacitor/core@7";
import { PushNotifications } from "https://esm.sh/@capacitor/push-notifications@7?deps=@capacitor/core@7";
import { LocalNotifications } from "https://esm.sh/@capacitor/local-notifications@7?deps=@capacitor/core@7";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getMessaging, getToken, onMessage, isSupported } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging.js";

const SUPABASE_URL = "https://uphuqwvhnocdjgadwuxt.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mbiE6GAxAPqosTHeqn5Fhw_Xlkh0K2y";
const VAPID_PUBLIC_KEY = "BA3O3w8XpjDm_G9gk-wQxlDTsJkP2tH5ij9YR-ZRSy6iU4tS46q_8G3FTvKWCRJmiiLshITyR1W7DfmAjV65cNA";
const firebaseConfig = {
  apiKey: "AIzaSyBcfwlMGiNb0Ic6UBHoYxX-8zMoDJgu85U",
  authDomain: "nd-call-10424.firebaseapp.com",
  projectId: "nd-call-10424",
  storageBucket: "nd-call-10424.firebasestorage.app",
  messagingSenderId: "424356946169",
  appId: "1:424356946169:web:945327b71d38ee058c4228"
};
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const statusNode = () => document.getElementById("pushStatus");
let pushSetupStarted = false;
function status(message) { const node = statusNode(); if (node) node.textContent = message; }

async function saveToken(token, platform) {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !session?.user) { status("Sign in to enable this device's notifications."); return; }
  const { error } = await supabase.from("nd_device_tokens").upsert({
    user_id: session.user.id, token, platform, updated_at: new Date().toISOString()
  }, { onConflict: "token" });
  if (error) { status("Notification registration needs the Supabase device-token SQL setup: " + error.message); return; }
  status(platform === "web" ? "This browser is registered for ND CALL notifications." : "This ND TOOLS device is registered for push notifications.");
}

async function setupNativePush() {
  if (!Capacitor.isNativePlatform() || pushSetupStarted) return;
  pushSetupStarted = true;
  try {
    await Promise.all([
      PushNotifications.createChannel({
        id: "nd_call_calls", name: "Incoming calls",
        description: "Incoming ND CALL ringing alerts",
        importance: 5, visibility: 1, sound: "default", vibration: true
      }),
      PushNotifications.createChannel({
        id: "nd_call_messages", name: "ND CALL messages",
        description: "New ND CALL chat messages",
        importance: 4, visibility: 1, sound: "default", vibration: true
      })
    ]).catch(() => {});
    let permission = await PushNotifications.checkPermissions();
    if (permission.receive !== "granted") permission = await PushNotifications.requestPermissions();
    if (permission.receive !== "granted") { status("Allow notifications in Android settings to receive ND CALL alerts."); return; }
    await PushNotifications.addListener("registration", token => saveToken(token.value, "android"));
    await PushNotifications.addListener("registrationError", error => status("Push registration failed: " + (error?.error || "Unknown error")));
    await PushNotifications.addListener("pushNotificationReceived", notification => {
      const data = notification?.data || {};
      if (data.type === "call") window.ND_CALL_START_RINGTONE?.();
      else window.ND_CALL_MESSAGE_TONE?.();
      const title = notification?.title || (data.type === "call" ? "Incoming ND CALL" : "New ND CALL message");
      const body = notification?.body || (data.type === "call" ? "Someone is calling you." : "You have a new message.");
      LocalNotifications.schedule({ notifications: [{
        id: Math.floor(Date.now() % 2147483000),
        title, body,
        channelId: data.type === "call" ? "nd_call_calls" : "nd_call_messages",
        sound: "default",
        extra: data
      }] }).catch(error => console.warn("ND CALL local notification:", error));
      status(title);
    });
    await PushNotifications.addListener("pushNotificationActionPerformed", action => openNotificationTarget(action?.notification?.data || {}));
    await PushNotifications.register();
    status("Setting up ND CALL notifications…");
  } catch (error) { status("Could not enable Android notifications: " + (error?.message || String(error))); }
}

function openNotificationTarget(data) {
  const target = new URL(window.location.href);
  target.searchParams.set("incoming", "1");
  if (typeof data.conversation_id === "string") target.searchParams.set("conversation", data.conversation_id);
  if (typeof data.caller_id === "string" && data.caller_id) target.searchParams.set("from", data.caller_id);
  window.location.href = target.toString();
}

async function setupWebPush() {
  if (pushSetupStarted || !("serviceWorker" in navigator) || !("Notification" in window)) return;
  pushSetupStarted = true;
  try {
    if (!(await isSupported())) { status("This browser does not support web push notifications."); return; }
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") { status("Allow notifications in your browser settings to receive ND CALL alerts."); return; }
    const registration = await navigator.serviceWorker.register("/nd-tools/firebase-messaging-sw.js");
    const app = initializeApp(firebaseConfig);
    const messaging = getMessaging(app);
    const token = await getToken(messaging, { vapidKey: VAPID_PUBLIC_KEY, serviceWorkerRegistration: registration });
    if (!token) { status("Could not register this browser for push notifications. Refresh and try again."); return; }
    await saveToken(token, "web");
    window.NDDesktopNotifications?.onClick?.(data => openNotificationTarget(data));
    onMessage(messaging, payload => {
      const kind = payload.data?.type;
      if (kind === "call") window.ND_CALL_START_RINGTONE?.();
      else window.ND_CALL_MESSAGE_TONE?.();
      const title = payload.notification?.title || "ND CALL";
      const body = payload.notification?.body || "You have a new notification.";
      if (document.visibilityState === "visible") {
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          const data = payload.data || {};
          const notification = window.NDDesktopNotifications
            ? null
            : new Notification(title, { body, icon: "/nd-tools/nd-tools-favicon-512.png", tag: "nd-call-" + (data.conversation_id || "alert"), requireInteraction: data.type === "call" });
          if (window.NDDesktopNotifications) window.NDDesktopNotifications.show(title, body, data);
          if (notification) notification.onclick = () => { window.focus(); openNotificationTarget(data); notification.close(); };
        }
      }
    });
  } catch (error) {
    console.error("ND CALL web push setup:", error);
    status("Could not enable browser push: " + (error?.message || String(error)));
  }
}

async function startPushForSignedInUser() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) return;
  if (Capacitor.isNativePlatform()) await setupNativePush();
  else await setupWebPush();
}
startPushForSignedInUser();
supabase.auth.onAuthStateChange((_event, session) => { if (session?.user) startPushForSignedInUser(); });
