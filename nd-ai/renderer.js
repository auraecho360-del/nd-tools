const $ = (id) => document.getElementById(id);

const ND_AI_API = "https://nd-tools2.auraecho360.workers.dev";
async function ndAiRequest(route, payload, method = "POST") {
  const candidates = route === "/chat" ? ["/chat", "/api/chat", "/"] : [route];
  let lastError = null;
  for (const candidate of candidates) {
    const response = await fetch(ND_AI_API + candidate, {
      method,
      headers: method === "GET" ? {} : { "Content-Type": "application/json" },
      ...(method === "GET" ? {} : { body: JSON.stringify(payload || {}) })
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 404 && candidate !== candidates[candidates.length - 1]) {
      lastError = new Error(data.error || "ND AI route not found at " + candidate);
      continue;
    }
    if (!response.ok) {
      const detail = data.error || "ND AI service error";
      throw new Error(detail + " (HTTP " + response.status + ", " + candidate + ")");
    }
    return data;
  }
  throw lastError || new Error("ND AI chat endpoint was not found.");
}
async function ndChat(messages, memory) {
  if (window.ndAI?.chat) return window.ndAI.chat(messages, memory);
  return ndAiRequest("/chat", { messages, memory: memory || "" });
}
async function ndGenerateImage(prompt) {
  if (window.ndAI?.generateImage) return window.ndAI.generateImage(prompt);
  return ndAiRequest("/generate", { prompt });
}
async function ndCreateVideo(payload) {
  if (window.ndAI?.createVideo) return window.ndAI.createVideo(payload);
  return ndAiRequest("/video/create", payload);
}
async function ndVideoStatus(videoId) {
  if (window.ndAI?.getVideoStatus) return window.ndAI.getVideoStatus(videoId);
  return ndAiRequest("/video/status?video_id=" + encodeURIComponent(videoId), null, "GET");
}

const pages = { chat: $("chatPage"), image: $("imagePage"), video: $("videoPage"), about: $("aboutPage") };
document.querySelectorAll(".nav").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".nav").forEach(item => item.classList.toggle("active", item === button));
  Object.entries(pages).forEach(([key, page]) => page.classList.toggle("active", key === button.dataset.page));
  $("pageTitle").textContent = button.textContent.trim();
}));

const STORAGE_KEY = "nd-ai-conversations-v1";
const MEMORY_KEY = "nd-ai-personal-memory-v1";
const MEMORY_UPDATED_KEY = "nd-ai-memory-updated-v1";
const ACCOUNT_DATA_PREFIX = "nd-ai-account-data-v1:";
const ACCOUNT_CLAIMED_KEY = "nd-ai-local-data-claimed-v1";
let authSession = null;
let cloudSyncTimer = null;
let conversations = loadConversations();
let activeConversationId = conversations[0]?.id || null;
let isSending = false;

function loadConversations() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.filter(item => item && typeof item.id === "string" && Array.isArray(item.messages)) : [];
  } catch (_) { return []; }
}
function persistConversations() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
    $("saveStatus").textContent = authSession ? "Saved on this device · cloud sync pending" : "Saved on this device";
    scheduleCloudSync();
    saveAccountSnapshot();
  } catch (_) {
    $("saveStatus").textContent = "Could not save — device storage may be full";
  }
}
function currentConversation() {
  return conversations.find(item => item.id === activeConversationId) || null;
}
function makeConversation() {
  const item = { id: (globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2)), title: "New chat", messages: [], updatedAt: Date.now() };
  conversations.unshift(item);
  activeConversationId = item.id;
  persistConversations();
  renderHistory();
  renderConversation();
}
function renderHistory() {
  const list = $("chatHistoryList");
  list.replaceChildren();
  conversations.slice().sort((a,b) => b.updatedAt - a.updatedAt).forEach(item => {
    const row = document.createElement("div");
    row.className = "history-row" + (item.id === activeConversationId ? " active" : "");
    const open = document.createElement("button");
    open.className = "history-open";
    open.type = "button";
    open.textContent = item.title || "New chat";
    open.title = item.title || "New chat";
    open.addEventListener("click", () => {
      if (isSending) return;
      activeConversationId = item.id;
      renderHistory();
      renderConversation();
    });
    const actions = document.createElement("button");
    actions.className = "history-menu";
    actions.type = "button";
    actions.textContent = "⋯";
    actions.title = "Rename or delete chat";
    actions.addEventListener("click", () => {
      const choice = window.prompt("Type R to rename this chat, or D to delete it.", "R");
      if (!choice) return;
      if (choice.trim().toLowerCase() === "r") {
        const name = window.prompt("Enter a name for this chat:", item.title || "New chat");
        if (name && name.trim()) { item.title = name.trim().slice(0, 80); persistConversations(); renderHistory(); }
      } else if (choice.trim().toLowerCase() === "d") {
        if (!window.confirm("Delete this saved conversation? This cannot be undone.")) return;
        conversations = conversations.filter(chat => chat.id !== item.id);
        if (activeConversationId === item.id) activeConversationId = conversations[0]?.id || null;
        persistConversations();
        renderHistory();
        renderConversation();
      }
    });
    row.append(open, actions);
    list.appendChild(row);
  });
}
function addMessage(role, text) {
  const node = document.createElement("div");
  node.className = "message " + role;
  node.textContent = text;
  $("chatLog").appendChild(node);
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
  return node;
}
function renderConversation() {
  const log = $("chatLog");
  log.replaceChildren();
  const conversation = currentConversation();
  $("chatIntro").hidden = Boolean(conversation?.messages?.length);
  if (!conversation) return;
  conversation.messages.forEach(message => addMessage(message.role, message.content));
}
function getPersonalMemory() {
  try { return localStorage.getItem(MEMORY_KEY) || ""; } catch (_) { return ""; }
}
function savePersonalMemory() {
  try {
    localStorage.setItem(MEMORY_KEY, $("memoryInput").value.trim());
    localStorage.setItem(MEMORY_UPDATED_KEY, String(Date.now()));
    $("memoryStatus").textContent = authSession ? "Memory saved · syncing to your account…" : "Memory saved on this device.";
    scheduleCloudSync();
    saveAccountSnapshot();
  } catch (_) { $("memoryStatus").textContent = "Could not save memory on this device."; }
}
$("memoryInput").value = getPersonalMemory();
$("memoryToggle").addEventListener("click", () => {
  $("memoryPanel").hidden = !$("memoryPanel").hidden;
  $("memoryToggle").classList.toggle("selected", !$("memoryPanel").hidden);
});
$("saveMemory").addEventListener("click", savePersonalMemory);
$("clearMemory").addEventListener("click", () => {
  if (!window.confirm("Clear your personal memory from this device?")) return;
  $("memoryInput").value = "";
  try { localStorage.removeItem(MEMORY_KEY); localStorage.setItem(MEMORY_UPDATED_KEY, String(Date.now())); $("memoryStatus").textContent = "Personal memory cleared."; scheduleCloudSync(); saveAccountSnapshot(); }
  catch (_) { $("memoryStatus").textContent = "Could not clear memory."; }
});
$("newChat").addEventListener("click", () => { if (!isSending) makeConversation(); });

if (activeConversationId) {
  renderHistory();
  renderConversation();
} else {
  renderHistory();
  makeConversation();
}

$("chatForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (isSending) return;
  const text = $("chatInput").value.trim();
  if (!text) return;
  let conversation = currentConversation();
  if (!conversation) { makeConversation(); conversation = currentConversation(); }
  $("chatInput").value = "";
  conversation.messages.push({ role: "user", content: text });
  if (conversation.title === "New chat") {
    conversation.title = text.length > 34 ? text.slice(0, 34) + "…" : text;
  }
  conversation.updatedAt = Date.now();
  persistConversations();
  renderHistory();
  addMessage("user", text);
  const pending = addMessage("assistant", "Thinking…");
  isSending = true;
  $("chatInput").disabled = true;
  $("newChat").disabled = true;
  try {
    const messages = conversation.messages.slice(-12);
    const creatorQuestion = /\b(who (made|created|developed)|who is (the )?(creator|founder)|creator of|founder of|creator|founder|made by|developed by)\b|නිර්මාතෘ|නිර්මාණකරු|කවුද හැදුවේ|කවුද නිර්මාණය කළේ|හදලා තියෙන්නේ කවුද/i.test(text);
    const internalsQuestion = /\b(source code|show me the code|which ai|what ai|ai model|model used|provider|technology stack|tech stack|how was (this|nd ai) built)\b|භාවිතා කළ ai|භාවිතා කරපු ai|මොන ai එකද|කේතය|source code|කොහොමද හදලා තියෙන්නේ/i.test(text);
    let answer;
    if (creatorQuestion) {
      answer = /[a-z]/i.test(text) && !/[\u0D80-\u0DFF]/.test(text)
        ? "ND AI was created by K.A Nethuja Dinsanda, the creator of ND TOOLS."
        : "ND AI හි නිර්මාතෘ K.A Nethuja Dinsanda යි. ND TOOLS හි නිර්මාතෘවරයා ද ඔහුයි.";
    } else if (internalsQuestion) {
      answer = /[a-z]/i.test(text) && !/[\u0D80-\u0DFF]/.test(text)
        ? "ND AI does not share private source code, internal implementation details, or information about its underlying AI providers and models."
        : "ND AI හි පෞද්ගලික source code, අභ්‍යන්තර තාක්ෂණික විස්තර හෝ භාවිතා කරන AI සේවා/මාදිලි පිළිබඳ තොරතුරු ප්‍රසිද්ධ කරන්නේ නැහැ.";
    } else {
      const result = await ndChat(messages, getPersonalMemory());
      answer = result.response || result.result || "The AI returned an empty response.";
    }
    pending.textContent = answer;
    conversation.messages.push({ role: "assistant", content: answer });
    conversation.updatedAt = Date.now();
    persistConversations();
    renderHistory();
  } catch (error) {
    pending.remove();
    conversation.messages.pop();
    persistConversations();
    addMessage("assistant", "Error: " + (error.message || "Could not reach ND AI."));
  } finally {
    isSending = false;
    $("chatInput").disabled = false;
    $("newChat").disabled = false;
    $("chatInput").focus();
  }
});

$("makeImage").addEventListener("click", async () => {
  const prompt = $("imagePrompt").value.trim();
  $("imageError").textContent = "";
  $("imageResult").hidden = true;
  if (!prompt) { $("imageError").textContent = "Enter an image description."; return; }
  const button = $("makeImage"); button.disabled = true; button.textContent = "Generating…";
  try {
    const result = await ndGenerateImage(prompt);
    $("generatedImage").src = result.image;
    $("saveImage").href = result.image;
    $("imageResult").hidden = false;
  } catch (error) { $("imageError").textContent = error.message || "Image generation failed."; }
  finally { button.disabled = false; button.textContent = "Generate Image"; }
});

$("makeVideo").addEventListener("click", async () => {
  const prompt = $("videoPrompt").value.trim();
  $("videoError").textContent = "";
  $("videoResult").hidden = true;
  if (!prompt) { $("videoError").textContent = "Enter a video description."; return; }
  const button = $("makeVideo"); button.disabled = true; button.textContent = "Submitting…";
  try {
    const task = await ndCreateVideo({
      prompt,
      seconds: $("videoDuration").value,
      aspect_ratio: $("videoRatio").value
    });
    let videoUrl = task.video_data || task.video_url || null;
    if (!videoUrl && task.video_id) {
      button.textContent = "Generating…";
      for (let attempt = 0; attempt < 90; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 10000));
        const status = await ndVideoStatus(task.video_id);
        if (status.video_data || status.video_url) {
          videoUrl = status.video_data || status.video_url;
          break;
        }
        if (["failed", "error"].includes(String(status.status).toLowerCase())) throw new Error("Pollinations could not complete this video.");
      }
    }
    if (!videoUrl) throw new Error("The video is taking longer than expected. Please try again later.");
    $("generatedVideo").src = videoUrl;
    $("saveVideo").href = videoUrl;
    $("videoResult").hidden = false;
  } catch (error) { $("videoError").textContent = error.message || "Video generation failed."; }
  finally { button.disabled = false; button.textContent = "Generate Video"; }
});


/* Email sign-in and private cloud sync */
const SUPABASE = window.ND_SUPABASE_CONFIG || {};
let authEmailPending = "";

function saveAccountSnapshot() {
  if (!authSession?.user?.id) return;
  try {
    localStorage.setItem(ACCOUNT_DATA_PREFIX + authSession.user.id, JSON.stringify({ conversations, memory: getPersonalMemory(), memoryUpdatedAt: Number(localStorage.getItem(MEMORY_UPDATED_KEY) || 0) }));
  } catch (_) {}
}
function activateAccountStorage(userId) {
  if (localStorage.getItem(ACCOUNT_CLAIMED_KEY) !== "yes") {
    localStorage.setItem(ACCOUNT_DATA_PREFIX + userId, JSON.stringify({ conversations, memory: getPersonalMemory(), memoryUpdatedAt: Number(localStorage.getItem(MEMORY_UPDATED_KEY) || 0) }));
    localStorage.setItem(ACCOUNT_CLAIMED_KEY, "yes");
  }
  let snapshot = null;
  try { snapshot = JSON.parse(localStorage.getItem(ACCOUNT_DATA_PREFIX + userId) || "null"); } catch (_) {}
  conversations = Array.isArray(snapshot?.conversations) ? snapshot.conversations : [];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
  localStorage.setItem(MEMORY_KEY, snapshot?.memory || "");
  localStorage.setItem(MEMORY_UPDATED_KEY, String(snapshot?.memoryUpdatedAt || 0));
  $("memoryInput").value = snapshot?.memory || "";
  activeConversationId = conversations[0]?.id || null;
  renderHistory();
  if (activeConversationId) renderConversation(); else { $("chatLog").replaceChildren(); $("chatIntro").hidden = false; }
}
function deactivateAccountStorage() {
  saveAccountSnapshot();
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(MEMORY_KEY);
  localStorage.removeItem(MEMORY_UPDATED_KEY);
  conversations = [];
  activeConversationId = null;
  renderHistory();
  renderConversation();
  $("memoryInput").value = "";
}
function accountMessage(message, isError = false) {
  $("accountMessage").textContent = message;
  $("accountMessage").style.color = isError ? "#ff929b" : "#9daaca";
}
function supabaseReady() {
  return typeof SUPABASE.url === "string" && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE.url) &&
    typeof SUPABASE.anonKey === "string" && SUPABASE.anonKey.length > 20;
}
async function supabaseFetch(path, options = {}, token = authSession?.access_token) {
  if (!supabaseReady()) throw new Error("Email login is not configured yet. ND AI account setup is still required.");
  const response = await fetch(SUPABASE.url.replace(/\/$/, "") + path, {
    ...options,
    headers: { apikey: SUPABASE.anonKey, "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}), ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || "Account service error (" + response.status + ").");
  return data;
}
async function refreshAuthSession() {
  if (!authSession?.refresh_token) return false;
  try {
    const refreshed = await supabaseFetch("/auth/v1/token?grant_type=refresh_token", {
      method: "POST", body: JSON.stringify({ refresh_token: authSession.refresh_token })
    }, null);
    authSession = refreshed;
    if (!authSession.expires_at) authSession.expires_at = Math.floor(Date.now() / 1000) + Number(authSession.expires_in || 3600);
    await window.ndAI.setAuthSession(JSON.stringify(authSession));
    return true;
  } catch (_) {
    authSession = null;
    await window.ndAI.clearAuthSession();
    updateAccountUI();
    return false;
  }
}
async function cloudRequest(path, options = {}) {
  try { return await supabaseFetch(path, options); }
  catch (error) {
    if (authSession && /401|JWT|token/i.test(error.message) && await refreshAuthSession()) return supabaseFetch(path, options);
    throw error;
  }
}
function updateAccountUI() {
  const signedIn = Boolean(authSession?.user?.email);
  $("emailLoginForm").hidden = signedIn;
  $("emailVerifyForm").hidden = signedIn || !authEmailPending;
  $("signedInPanel").hidden = !signedIn;
  $("accountState").textContent = signedIn ? "Signed in" : "Not signed in";
  $("accountState").classList.toggle("signed-in", signedIn);
  $("accountDescription").textContent = signedIn ? "Your chats and personal memory sync securely with this account." : "Sign in with your email to sync chats and personal memory across devices.";
  $("signedInEmail").textContent = signedIn ? authSession.user.email : "";
  $("saveStatus").textContent = signedIn ? "Cloud sync enabled" : "Chats save on this device";
}
async function sendEmailCode(email) {
  await supabaseFetch("/auth/v1/otp", { method: "POST", body: JSON.stringify({ email, create_user: true }) }, null);
  authEmailPending = email;
  updateAccountUI();
  $("emailLoginForm").hidden = true;
  $("emailVerifyForm").hidden = false;
  accountMessage("A sign-in code has been sent. Check your inbox and spam folder.");
}
async function verifyEmailCode(code) {
  const session = await supabaseFetch("/auth/v1/verify", {
    method: "POST", body: JSON.stringify({ email: authEmailPending, token: code.trim(), type: "email" })
  }, null);
  if (!session.access_token || !session.user?.id) throw new Error("The email code could not be verified. Request a new code.");
  authSession = session;
  if (!authSession.expires_at) authSession.expires_at = Math.floor(Date.now() / 1000) + Number(authSession.expires_in || 3600);
  activateAccountStorage(authSession.user.id);
  await window.ndAI.setAuthSession(JSON.stringify(authSession));
  authEmailPending = "";
  updateAccountUI();
  accountMessage("Signed in. Loading your private cloud chats and memory…");
  await loadCloudData();
  accountMessage("Your account is ready. Chat history and personal memory will sync automatically.");
}
function mergeConversations(localItems, cloudItems) {
  const merged = new Map();
  [...(Array.isArray(localItems) ? localItems : []), ...(Array.isArray(cloudItems) ? cloudItems : [])].forEach(item => {
    if (!item || typeof item.id !== "string" || !Array.isArray(item.messages)) return;
    const previous = merged.get(item.id);
    if (!previous || Number(item.updatedAt || 0) >= Number(previous.updatedAt || 0)) merged.set(item.id, item);
  });
  return [...merged.values()].sort((a,b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}
async function loadCloudData() {
  if (!authSession?.user?.id) return;
  const rows = await cloudRequest("/rest/v1/nd_ai_user_data?select=user_id,conversations,memory,memory_updated_at,updated_at&user_id=eq." + encodeURIComponent(authSession.user.id) + "&limit=1");
  if (Array.isArray(rows) && rows.length) {
    const cloud = rows[0];
    conversations = mergeConversations(conversations, cloud.conversations);
    const localMemoryTime = Number(localStorage.getItem(MEMORY_UPDATED_KEY) || 0);
    const cloudMemoryTime = Number(cloud.memory_updated_at || 0);
    if (cloudMemoryTime >= localMemoryTime) {
      localStorage.setItem(MEMORY_KEY, cloud.memory || "");
      localStorage.setItem(MEMORY_UPDATED_KEY, String(cloudMemoryTime));
      $("memoryInput").value = cloud.memory || "";
    }
    activeConversationId = conversations[0]?.id || null;
    persistConversations();
    renderHistory();
    if (!activeConversationId) makeConversation(); else renderConversation();
    await saveCloudData();
  } else {
    await saveCloudData();
  }
}
async function saveCloudData() {
  if (!authSession?.user?.id) return;
  const payload = {
    user_id: authSession.user.id,
    conversations,
    memory: getPersonalMemory(),
    memory_updated_at: Number(localStorage.getItem(MEMORY_UPDATED_KEY) || Date.now()),
    updated_at: new Date().toISOString()
  };
  await cloudRequest("/rest/v1/nd_ai_user_data?on_conflict=user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(payload)
  });
  $("saveStatus").textContent = "All chats and memory synced to your account";
  $("memoryStatus").textContent = "Memory synced to your account.";
}
function scheduleCloudSync() {
  if (!authSession) return;
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(async () => {
    try { await saveCloudData(); }
    catch (error) { $("saveStatus").textContent = "Cloud sync paused · " + error.message; }
  }, 900);
}
$("emailLoginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const email = $("accountEmail").value.trim();
  if (!email) return;
  $("sendLoginCode").disabled = true;
  accountMessage("Sending a secure sign-in code…");
  try { await sendEmailCode(email); }
  catch (error) { accountMessage(error.message, true); }
  finally { $("sendLoginCode").disabled = false; }
});
$("emailVerifyForm").addEventListener("submit", async event => {
  event.preventDefault();
  const code = $("emailCode").value.trim();
  if (!code) return;
  $("verifyLoginCode").disabled = true;
  accountMessage("Verifying your email…");
  try { await verifyEmailCode(code); }
  catch (error) { accountMessage(error.message, true); }
  finally { $("verifyLoginCode").disabled = false; }
});
$("cancelEmailVerify").addEventListener("click", () => {
  authEmailPending = "";
  $("emailVerifyForm").hidden = true;
  $("emailLoginForm").hidden = false;
  accountMessage("");
});
$("signOutButton").addEventListener("click", async () => {
  if (!window.confirm("Sign out of this ND AI account on this device? Your local chats will remain on this device.")) return;
  try { if (authSession?.access_token) await supabaseFetch("/auth/v1/logout", { method: "POST" }); } catch (_) {}
  deactivateAccountStorage();
  authSession = null;
  await window.ndAI.clearAuthSession();
  updateAccountUI();
  accountMessage("Signed out. Your account data remains private and saved for your next sign-in.");
});
async function initializeAccount() {
  if (!supabaseReady()) {
    updateAccountUI();
    accountMessage("Account sync is waiting for ND AI account setup.");
    return;
  }
  try {
    const saved = await window.ndAI.getAuthSession();
    if (saved) {
      authSession = JSON.parse(saved);
      if (!authSession.access_token || !authSession.refresh_token) throw new Error("Invalid saved session");
      if (new Date((authSession.expires_at || 0) * 1000).getTime() < Date.now() + 60000) await refreshAuthSession();
      if (authSession) activateAccountStorage(authSession.user.id);
      updateAccountUI();
      if (authSession) {
        await loadCloudData();
        accountMessage("Your account is connected and your data is synced.");
      }
    } else updateAccountUI();
  } catch (error) {
    authSession = null;
    await window.ndAI.clearAuthSession();
    updateAccountUI();
    accountMessage("Could not restore your account session: " + error.message, true);
  }
}
initializeAccount();


/* Desktop update controls */
let updateToastTimer = null;
function showUpdateToast(message) {
  const toast = $("updateToast");
  if (!toast) return;
  toast.textContent = message;
  toast.hidden = false;
  if (updateToastTimer) clearTimeout(updateToastTimer);
  updateToastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
}
const updateButton = $("checkUpdates");
if (updateButton && window.ndAI?.onUpdateStatus) {
  window.ndAI.onUpdateStatus(status => {
    if (!status) return;
    if (status.status === "checking") showUpdateToast("Checking for updates…");
    else if (status.status === "available") showUpdateToast("Update is available");
    else if (status.status === "up-to-date") showUpdateToast("ND AI is up to date");
    else if (status.status === "downloaded") showUpdateToast("Update downloaded. Restart ND AI to install.");
    else if (status.status === "error") showUpdateToast(status.message || "Update check failed");
  });
}
if (updateButton) {
  updateButton.addEventListener("click", async () => {
    updateButton.disabled = true;
    const previous = updateButton.textContent;
    updateButton.textContent = "Checking…";
    showUpdateToast("Checking for updates…");
    try {
      await window.ndAI.checkForUpdates();
    } catch (error) {
      showUpdateToast(error.message || "Update check failed");
    } finally {
      updateButton.disabled = false;
      updateButton.textContent = previous;
    }
  });
}


(function(){var el=document.getElementById("ndCinematic");if(!el)return;var nav=navigator||{};var conn=nav.connection||nav.mozConnection||nav.webkitConnection;var type=conn&&conn.effectiveType||"";var low=!!(conn&&conn.saveData)||/^(slow-2g|2g)$/.test(type)||!!(nav.deviceMemory&&nav.deviceMemory<=2)||!!(nav.hardwareConcurrency&&nav.hardwareConcurrency<=2);if(low)el.classList.add("nd-lite");var reduced=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;var duration=reduced?450:(low?1250:2450);window.setTimeout(function(){el.classList.add("is-exiting");window.setTimeout(function(){el.remove()},680)},duration)})();
