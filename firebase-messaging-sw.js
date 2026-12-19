importScripts("https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyBcfwlMGiNb0Ic6UBHoYxX-8zMoDJgu85U",
  authDomain: "nd-call-10424.firebaseapp.com",
  projectId: "nd-call-10424",
  storageBucket: "nd-call-10424.firebasestorage.app",
  messagingSenderId: "424356946169",
  appId: "1:424356946169:web:945327b71d38ee058c4228"
});

const messaging = firebase.messaging();
messaging.onBackgroundMessage(payload => {
  const title = payload.notification?.title || "ND CALL";
  const options = {
    body: payload.notification?.body || "You have a new notification.",
    icon: "/nd-tools/nd-tools-favicon-512.png",
    badge: "/nd-tools/favicon.ico",
    tag: "nd-call-" + (payload.data?.conversation_id || "alert"),
    data: payload.data || {},
    requireInteraction: payload.data?.type === "call",
    renotify: true,
    silent: false,
    vibrate: payload.data?.type === "call" ? [500, 250, 500, 250, 900] : [180, 100, 180]
  };
  self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = new URL("/nd-tools/nd-call.html", self.location.origin);
  target.searchParams.set("incoming", "1");
  if (typeof data.conversation_id === "string") target.searchParams.set("conversation", data.conversation_id);
  if (typeof data.caller_id === "string" && data.caller_id) target.searchParams.set("from", data.caller_id);
  event.waitUntil((async () => {
    const clientsList = await clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clientsList) {
      if ("focus" in client) { await client.navigate(target.href); return client.focus(); }
    }
    return clients.openWindow(target.href);
  })());
});
