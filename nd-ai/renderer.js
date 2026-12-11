const $ = (id) => document.getElementById(id);
const pages = { chat: $("chatPage"), image: $("imagePage"), video: $("videoPage") };
document.querySelectorAll(".nav").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".nav").forEach(item => item.classList.toggle("active", item === button));
  Object.entries(pages).forEach(([key, page]) => page.classList.toggle("active", key === button.dataset.page));
  $("pageTitle").textContent = button.textContent.trim();
}));

const STORAGE_KEY = "nd-ai-conversations-v1";
const MEMORY_KEY = "nd-ai-personal-memory-v1";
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
    $("saveStatus").textContent = "Saved on this device";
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
    $("memoryStatus").textContent = "Memory saved on this device.";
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
  try { localStorage.removeItem(MEMORY_KEY); $("memoryStatus").textContent = "Personal memory cleared."; }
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
    const result = await window.ndAI.chat(messages, getPersonalMemory());
    const answer = result.response || result.result || "The AI returned an empty response.";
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
    const result = await window.ndAI.generateImage(prompt);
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
    const task = await window.ndAI.createVideo({
      prompt,
      seconds: $("videoDuration").value,
      aspect_ratio: $("videoRatio").value
    });
    if (!task.video_id) throw new Error("The video service did not return a task ID.");
    button.textContent = "Generating…";
    let videoUrl = null;
    for (let attempt = 0; attempt < 90; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10000));
      const status = await window.ndAI.getVideoStatus(task.video_id);
      if (["completed", "success", "succeeded"].includes(String(status.status).toLowerCase())) {
        videoUrl = status.video_url; break;
      }
      if (["failed", "error"].includes(String(status.status).toLowerCase())) throw new Error("The AI provider could not complete this video.");
    }
    if (!videoUrl) throw new Error("The video is taking longer than expected. Please try again later.");
    $("generatedVideo").src = videoUrl;
    $("saveVideo").href = videoUrl;
    $("videoResult").hidden = false;
  } catch (error) { $("videoError").textContent = error.message || "Video generation failed."; }
  finally { button.disabled = false; button.textContent = "Generate Video"; }
});
