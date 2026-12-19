import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Capacitor } from "https://esm.sh/@capacitor/core@7";
import { Browser } from "https://esm.sh/@capacitor/browser@7?deps=@capacitor/core@7";
import { App } from "https://esm.sh/@capacitor/app@7?deps=@capacitor/core@7";

const SUPABASE_URL = "https://uphuqwvhnocdjgadwuxt.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mbiE6GAxAPqosTHeqn5Fhw_Xlkh0K2y";
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const byId = id => document.getElementById(id);
let currentUser = null;
let currentConversationId = null;
let messageChannel = null;
let profileCache = new Map();

window.ND_CALL_SEND_PUSH = async (type, conversationId) => {
  if (!conversationId) return;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return;
  const response = await fetch("https://nd-tools.auraecho360.workers.dev/nd-call/push", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + session.access_token },
    body: JSON.stringify({ type, conversation_id: conversationId })
  });
  if (!response.ok) throw new Error("Push notification request failed.");
  return response.json();
};

function setAuthStatus(message) {
  const node = byId("authStatus");
  if (node) node.textContent = message;
}
function showView(name) {
  document.querySelector('[data-view="' + name + '"]')?.click();
}
function showAuthGate(show, message) {
  const gate = byId("authGate");
  if (gate) gate.hidden = !show;
  const status = byId("authGateStatus");
  if (status && message) status.textContent = message;
  document.body.classList.toggle("auth-locked", show);
}
function showSignedIn(user, profile) {
  showAuthGate(false);
  byId("topCallId").textContent = profile?.call_id || "Assigning…";
  window.ND_CALL_PERMANENT_ID = profile?.call_id || null;
  byId("accountName").textContent = profile?.display_name || user.user_metadata?.full_name || "ND CALL user";
  byId("accountEmail").textContent = user.email || "Account connected";
  byId("accountCallId").textContent = profile?.call_id || "Assigning…";
  byId("accountAvatar").textContent = (profile?.display_name || "ND").trim().slice(0, 2).toUpperCase();
  byId("googleSignIn").hidden = true;
  byId("googleSignOut").hidden = false;
  const profileId = byId("profileId");
  if (profileId) profileId.textContent = profile?.call_id || "Not assigned";
}
function showSignedOut() {
  showAuthGate(true, "Sign in with Google, Microsoft or email to unlock ND CALL.");
  byId("topCallId").textContent = "Sign in required";
  window.ND_CALL_PERMANENT_ID = null; window.ND_CALL_ACTIVE_FRIEND_ID = null;
  byId("accountName").textContent = "ND CALL account";
  byId("accountEmail").textContent = "Sign in to sync your account and messages.";
  byId("accountCallId").textContent = "Not assigned";
  byId("accountAvatar").textContent = "ND";
  byId("googleSignIn").hidden = false;
  byId("googleSignOut").hidden = true;
  byId("conversationList").replaceChildren();
  const empty = document.createElement("p");
  empty.className = "wa-chat-empty";
  empty.textContent = "Sign in to load your conversations.";
  byId("conversationList").append(empty);
  byId("activeChat").hidden = true;
  byId("view-chats").classList.remove("chat-open");
  byId("chatPlaceholder").hidden = false;
  currentConversationId = null;
  if (messageChannel) supabase.removeChannel(messageChannel);
  messageChannel = null;
}
async function loadProfile(user) {
  const { data, error } = await supabase
    .from("nd_profiles")
    .select("user_id, call_id, display_name, avatar_url")
    .eq("user_id", user.id)
    .single();
  if (error) throw error;
  profileCache.set(user.id, data);
  showSignedIn(user, data);
}
function safeElement(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}
async function loadConversations() {
  if (!currentUser) return;
  const list = byId("conversationList");
  list.replaceChildren();
  const { data: memberships, error } = await supabase
    .from("nd_conversation_members")
    .select("conversation_id")
    .eq("user_id", currentUser.id);
  if (error) throw error;
  if (!memberships?.length) {
    list.append(safeElement("p", "wa-chat-empty", "No chats yet. Enter a friend's 6-digit ID above to start."));
    return;
  }
  const conversations = [];
  for (const membership of memberships) {
    const { data: members, error: memberError } = await supabase
      .from("nd_conversation_members")
      .select("user_id")
      .eq("conversation_id", membership.conversation_id);
    if (memberError) continue;
    const other = (members || []).find(row => row.user_id !== currentUser.id);
    if (!other) continue;
    const { data: profile } = await supabase
      .from("nd_profiles")
      .select("user_id, call_id, display_name")
      .eq("user_id", other.user_id)
      .maybeSingle();
    if (!profile) continue;
    profileCache.set(profile.user_id, profile);
    const { data: latest } = await supabase.from("nd_messages")
      .select("body, created_at")
      .eq("conversation_id", membership.conversation_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    conversations.push({ id: membership.conversation_id, profile, latest });
  }
  conversations.sort((a,b) => new Date(b.latest?.created_at || 0) - new Date(a.latest?.created_at || 0));
  const search = (byId("sideSearch")?.value || "").trim().toLowerCase();
  for (const conversation of conversations) {
    const profile = conversation.profile;
    const lastText = conversation.latest?.body || "No messages yet";
    const label = profile.display_name || "ND CALL user";
    if (search && !(label.toLowerCase().includes(search) || String(profile.call_id).includes(search) || lastText.toLowerCase().includes(search))) continue;
    const item = safeElement("button", "wa-conversation-item");
    item.type = "button";
    item.append(safeElement("span", "wa-contact-avatar", label.slice(0, 2).toUpperCase()));
    const details = safeElement("span", "wa-conversation-details");
    details.append(safeElement("strong", "", label));
    details.append(safeElement("small", "wa-conversation-preview", lastText));
    const meta = safeElement("small", "wa-conversation-meta",
      (conversation.latest?.created_at ? new Date(conversation.latest.created_at).toLocaleString([], {month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}) : "ID " + profile.call_id));
    details.append(meta);
    item.append(details);
    item.addEventListener("click", () => openConversation(conversation.id, profile));
    list.append(item);
  }
  if (!list.children.length) list.append(safeElement("p", "wa-chat-empty", search ? "No matching chats." : "No conversations found."));
}
async function openConversation(conversationId, profile) {
  currentConversationId = conversationId;
  window.ND_CALL_ACTIVE_CONVERSATION_ID = conversationId;
  byId("chatPlaceholder").hidden = true;
  byId("activeChat").hidden = false;
  byId("view-chats").classList.add("chat-open");
  byId("activeChatName").textContent = profile.display_name || "ND CALL user";
  byId("activeChatId").textContent = "ND CALL ID: " + profile.call_id;
  window.ND_CALL_ACTIVE_FRIEND_ID = profile.call_id;
  window.ND_CALL_PERMANENT_ID = profileCache.get(currentUser?.id)?.call_id || window.ND_CALL_PERMANENT_ID;
  await loadMessages();
  if (messageChannel) await supabase.removeChannel(messageChannel);
  messageChannel = supabase.channel("nd-call-messages-" + conversationId)
    .on("postgres_changes", {
      event: "INSERT", schema: "public", table: "nd_messages",
      filter: "conversation_id=eq." + conversationId
    }, payload => {
      if (payload.new) appendMessage(payload.new);
    }).subscribe();
}
function appendMessage(message) {
  const list = byId("messageList");
  if (list.querySelector('[data-message-id="' + message.id + '"]')) return;
  const own = message.sender_id === currentUser?.id;
  const bubble = safeElement("div", own ? "wa-message own" : "wa-message");
  bubble.dataset.messageId = message.id;
  bubble.append(safeElement("div", "wa-message-body", message.body));
  const time = new Date(message.created_at);
  bubble.append(safeElement("small", "wa-message-time", time.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})));
  list.append(bubble);
  list.scrollTop = list.scrollHeight;
}
async function loadMessages() {
  const list = byId("messageList");
  list.replaceChildren();
  const { data, error } = await supabase.from("nd_messages")
    .select("id, conversation_id, sender_id, body, created_at")
    .eq("conversation_id", currentConversationId)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw error;
  (data || []).forEach(appendMessage);
}
async function startChat(rawId) {
  const id = String(rawId || "").replace(/\D/g, "").slice(0, 6);
  if (!/^\d{6}$/.test(id)) {
    setAuthStatus("Enter a valid 6-digit ND CALL ID.");
    return;
  }
  if (!currentUser) {
    setAuthStatus("Sign in with Google before starting a chat.");
    showView("profile");
    return;
  }
  setAuthStatus("Finding account…");
  const { data, error } = await supabase.rpc("nd_start_direct_chat", { friend_call_id: id });
  if (error) {
    setAuthStatus(error.message || "Could not start this chat.");
    return;
  }
  byId("newChatId").value = "";
  byId("contactFriendId").value = "";
  await loadConversations();
  const { data: profile } = await supabase.from("nd_profiles")
    .select("user_id, call_id, display_name").eq("call_id", id).single();
  if (profile) {
    await openConversation(data, profile);
    showView("chats");
    setAuthStatus("Chat is ready.");
  }
}
async function sendMessage(event) {
  event.preventDefault();
  if (!currentUser || !currentConversationId) return;
  const input = byId("messageInput");
  const body = input.value.trim();
  if (!body) return;
  input.disabled = true;
  const { error } = await supabase.from("nd_messages").insert({
    conversation_id: currentConversationId,
    sender_id: currentUser.id,
    body
  });
  input.disabled = false;
  if (error) {
    setAuthStatus("Message could not be sent: " + error.message);
    return;
  }
  input.value = "";
  window.ND_CALL_SEND_PUSH("message", currentConversationId).catch(error => console.warn("ND CALL message push:", error));
}
async function handleSession(session) {
  currentUser = session?.user || null;
  if (!currentUser) {
    showSignedOut();
    setAuthStatus("Your ND CALL account is signed out.");
    return;
  }
  try {
    await loadProfile(currentUser);
    setAuthStatus("Account connected. Your permanent 6-digit ID is ready.");
    await loadConversations();
    const incomingParams = new URLSearchParams(location.search);
    if (incomingParams.get("incoming") === "1") {
      window.ND_CALL_ACTIVE_CONVERSATION_ID = incomingParams.get("conversation") || null;
      window.ND_CALL_ACTIVE_FRIEND_ID = incomingParams.get("from") || null;
      showView("calls");
      window.ND_CALL_WAKE_ON_OPEN?.().catch(error => console.warn("ND CALL wake:", error));
    }
  } catch (error) {
    setAuthStatus("Account setup is not ready. Run the ND CALL SQL in Supabase, then sign in again. " + error.message);
  }
}

let nativeOAuthListenerReady = false;
async function prepareNativeOAuthReturn() {
  if (!Capacitor.isNativePlatform() || nativeOAuthListenerReady) return;
  nativeOAuthListenerReady = true;
  await App.addListener("appUrlOpen", async ({ url }) => {
    if (!url || !url.startsWith("ndtools://login-callback")) return;
    try {
      const callback = new URL(url);
      const code = callback.searchParams.get("code");
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
      } else if (callback.searchParams.get("error_description")) {
        throw new Error(callback.searchParams.get("error_description"));
      }
      await Browser.close().catch(() => {});
    } catch (error) {
      setAuthStatus("Account sign-in could not finish: " + (error.message || String(error)));
    }
  });
}
prepareNativeOAuthReturn().catch(error => console.warn("ND CALL native OAuth setup:", error));

async function beginOAuthSignIn(provider, providerLabel) {
  const gateStatus = byId("authGateStatus");
  if (gateStatus) gateStatus.textContent = "Opening " + providerLabel + " sign-in…";
  try {
    const nativeApp = Capacitor.isNativePlatform();
    const electronApp = navigator.userAgent.includes("NDToolsElectron");
    const redirectTo = nativeApp ? "ndtools://login-callback" : window.location.origin + window.location.pathname;
    const options = { redirectTo, skipBrowserRedirect: nativeApp || electronApp };
    if (provider === "azure") options.scopes = "email";
    const { data, error } = await supabase.auth.signInWithOAuth({ provider, options });
    if (error) throw error;
    if (nativeApp && data.url) { await Browser.open({ url: data.url, presentationStyle: "popover" }); return; }
    if (electronApp && data.url) { window.location.assign(data.url); return; }
  } catch (error) {
    showAuthGate(true, providerLabel + " sign-in failed: " + error.message + ". Check that this provider is enabled in Supabase.");
  }
}
async function beginGoogleSignIn() { return beginOAuthSignIn("google", "Google"); }
byId("emailAuthForm").addEventListener("submit", async event => {
  event.preventDefault();
  const email = byId("authEmail").value.trim();
  const password = byId("authPassword").value;
  const status = byId("authGateStatus");
  status.textContent = "Signing in…";
  try {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    status.textContent = "Signed in successfully.";
  } catch (error) {
    status.textContent = "Email sign-in failed: " + error.message;
  }
});
function getEmailInbox(email) {
  const domain = (email.split("@")[1] || "").toLowerCase();
  if (["gmail.com", "googlemail.com"].includes(domain)) return { name: "Gmail", url: "https://mail.google.com/" };
  if (["outlook.com", "hotmail.com", "live.com", "msn.com", "hotmail.co.uk", "outlook.co.uk"].includes(domain)) return { name: "Outlook", url: "https://outlook.live.com/mail/0/" };
  if (["yahoo.com", "yahoo.co.uk", "yahoo.co.in"].includes(domain)) return { name: "Yahoo Mail", url: "https://mail.yahoo.com/" };
  if (["icloud.com", "me.com", "mac.com"].includes(domain)) return { name: "iCloud Mail", url: "https://www.icloud.com/mail/" };
  if (["proton.me", "protonmail.com"].includes(domain)) return { name: "Proton Mail", url: "https://mail.proton.me/" };
  return { name: "your email app", url: "mailto:" };
}
function showEmailVerificationPopup(email) {
  const popup = byId("emailVerificationPopup");
  const message = byId("emailVerificationMessage");
  const openButton = byId("openVerificationEmail");
  const inbox = getEmailInbox(email);
  if (!popup || !openButton) return;
  message.textContent = "We sent a verification link to " + email + ". Open " + inbox.name + " and select the confirmation link to activate your ND CALL account.";
  openButton.textContent = "Open " + inbox.name;
  openButton.onclick = () => {
    if (inbox.url === "mailto:") window.location.href = inbox.url;
    else window.open(inbox.url, "_blank", "noopener,noreferrer");
  };
  popup.hidden = false;
  popup.setAttribute("aria-hidden", "false");
}
byId("closeVerificationPopup").addEventListener("click", () => {
  byId("emailVerificationPopup").hidden = true;
  byId("emailVerificationPopup").setAttribute("aria-hidden", "true");
});
byId("emailSignUp").addEventListener("click", async () => {
  const email = byId("authEmail").value.trim();
  const password = byId("authPassword").value;
  const status = byId("authGateStatus");
  const button = byId("emailSignUp");
  if (!email || password.length < 8) { status.textContent = "Enter a valid email and a password with at least 8 characters."; return; }
  button.disabled = true;
  status.textContent = "Creating your account…";
  try {
    const redirectTo = window.location.origin + window.location.pathname;
    const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } });
    if (error) throw error;
    if (data.session) {
      status.textContent = "Account created. You are signed in.";
    } else {
      status.textContent = "Verification email sent. Please confirm your address.";
      showEmailVerificationPopup(email);
    }
  } catch (error) {
    status.textContent = "Account creation failed: " + error.message;
  } finally {
    button.disabled = false;
  }
});
byId("emailReset").addEventListener("click", async () => {
  const email = byId("authEmail").value.trim();
  const status = byId("authGateStatus");
  if (!email) { status.textContent = "Enter your email address first."; return; }
  status.textContent = "Sending password reset email…";
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
    if (error) throw error;
    status.textContent = "If this email is registered, a password reset link will be sent.";
  } catch (error) { status.textContent = "Password reset request failed: " + error.message; }
});

byId("googleSignIn").addEventListener("click", beginGoogleSignIn);
byId("authGateSignIn").addEventListener("click", beginGoogleSignIn);
byId("googleSignOut").addEventListener("click", async () => {
  const { error } = await supabase.auth.signOut();
  if (error) setAuthStatus("Sign-out error: " + error.message);
  else setAuthStatus("You have signed out.");
});
byId("startChatButton").addEventListener("click", () => startChat(byId("newChatId").value));
byId("newChatId").addEventListener("input", event => {
  event.target.value = event.target.value.replace(/\D/g, "").slice(0, 6);
});
byId("contactFriendId").addEventListener("input", event => {
  event.target.value = event.target.value.replace(/\D/g, "").slice(0, 6);
});
byId("contactChatBtn").addEventListener("click", () => startChat(byId("contactFriendId").value));
byId("messageForm").addEventListener("submit", sendMessage);
byId("sideSearch")?.addEventListener("input", () => loadConversations().catch(error => setAuthStatus(error.message)));
byId("chatCallShortcut").addEventListener("click", () => {
  const id = byId("activeChatId").textContent.replace(/\D/g, "");
  byId("friendId").value = id;
  showView("calls");
  if (!byId("callFriend").disabled) byId("callFriend").click();
  else setAuthStatus("Enable camera and microphone in Calls before calling.");
});

const { data: { session } } = await supabase.auth.getSession();
await handleSession(session);
supabase.auth.onAuthStateChange((_event, sessionNow) => {
  queueMicrotask(() => handleSession(sessionNow));
});
