const $ = (id) => document.getElementById(id);

// Register a dedicated, network-only service worker for ND AI. This narrower
// scope takes precedence over the parent ND TOOLS PWA worker.
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./nd-ai-sw.js", { updateViaCache: "none" })
    .then(registration => registration.update())
    .catch(error => console.warn("ND AI fresh-asset worker could not register:", error));
}

const ND_AI_API = "https://nd-tools2.auraecho360.workers.dev";
let webSearchEnabled = false;
let pendingFileContext = "";
let pendingFileName = "";
let pendingImageData = "";
let pendingImageName = "";
let pendingVideoFile = null;
let pendingVideoDuration = 0;
let ndFfmpegInstance = null;
let ndFfmpegReady = false;

async function ndAiRequest(route, payload, method = "POST") {
  // Never fall back to POST /: the root is a health endpoint, not a chat API.
  const candidates = route === "/chat" || route === "/api/chat" ? ["/api/chat", "/chat"] : [route];
  let lastError = null;
  for (const candidate of candidates) {
    let response;
    try {
      response = await fetch(ND_AI_API + candidate, {
        method,
        headers: method === "GET" ? {} : { "Content-Type": "application/json" },
        ...(method === "GET" ? {} : { body: JSON.stringify(payload || {}) })
      });
    } catch (error) {
      throw new Error("Could not connect to ND AI. Check your internet connection and try again.");
    }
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
async function ndChat(messages, memory, options = {}) {
  if (window.ndAI?.isDesktop === true && window.ndAI?.chat) {
    return window.ndAI.chat(messages, memory);
  }
  return ndAiRequest("/api/chat", {
    messages,
    memory: memory || "",
    web_search: options.webSearch === true,
    file_context: options.fileContext || ""
  });
}
async function ndVision(messages, prompt, image) {
  return ndAiRequest("/api/vision", { messages, prompt, image });
}
async function ndGenerateImage(prompt) {
  if (window.ndAI?.isDesktop === true && window.ndAI?.generateImage) return window.ndAI.generateImage(prompt);
  return ndAiRequest("/generate", { prompt });
}
async function ndCreateVideo(payload) {
  if (window.ndAI?.isDesktop === true && window.ndAI?.createVideo) return window.ndAI.createVideo(payload);
  return ndAiRequest("/video/create", payload);
}
async function ndVideoStatus(videoId) {
  if (window.ndAI?.isDesktop === true && window.ndAI?.getVideoStatus) return window.ndAI.getVideoStatus(videoId);
  return ndAiRequest("/video/status?video_id=" + encodeURIComponent(videoId), null, "GET");
}


let ndSupportPollTimer = null;
let ndSupportSeenMessages = new Set();
function startSupportReplyPolling(conversationId) {
  if (ndSupportPollTimer) clearInterval(ndSupportPollTimer);
  ndSupportSeenMessages = new Set();
  const poll = async () => {
    if (!authSession?.access_token) return;
    try {
      const response = await fetch(ND_AI_API + "/api/support/messages?conversation_id=" + encodeURIComponent(conversationId), {
        headers: { Authorization: "Bearer " + authSession.access_token }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) return;
      for (const item of (data.messages || [])) {
        if (item.sender_type === "agent" && !ndSupportSeenMessages.has(item.id)) {
          ndSupportSeenMessages.add(item.id);
          addMessage("assistant", "Live Agent: " + item.body);
        }
      }
      if (data.conversation?.status === "closed") {
        clearInterval(ndSupportPollTimer);
        ndSupportPollTimer = null;
        addMessage("assistant", "මෙම Live Agent සංවාදය අවසන් කර ඇත. නැවත අවශ්‍ය නම් Live Agent ඉල්ලන්න.");
        const key = authSession?.user?.id ? "nd-ai-support-conversation:" + authSession.user.id : "";
        if (key) localStorage.removeItem(key);
      }
    } catch (_) {}
  };
  poll();
  ndSupportPollTimer = setInterval(poll, 6000);
}

const pages = { chat: $("chatPage"), image: $("imagePage"), video: $("videoPage"), studio: $("studioPage"), tasks: $("tasksPage"), about: $("aboutPage") };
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
function buildInlineCodePreview(answer) {
  if (typeof answer !== "string") return null;
  const fencePattern = /(?:\x60{3})([^\r\n]*)\r?\n?([\s\S]*?)(?:\x60{3})/g;
  const blocks = [...answer.matchAll(fencePattern)].map(match => ({
    language: (match[1] || "").trim().toLowerCase().split(/\s+/)[0],
    code: match[2].replace(/^\r?\n|\r?\n$/g, "")
  }));
  if (!blocks.length) return null;

  const htmlBlock = blocks.find(block => ["html", "htm", "html5", "xhtml"].includes(block.language))
    || blocks.find(block => /<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(block.code));
  const cssBlock = blocks.find(block => block.language === "css");
  const jsBlock = blocks.find(block => ["js", "javascript"].includes(block.language));

  let page = htmlBlock ? htmlBlock.code :
    "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head><body><main id=\"app\"></main></body></html>";

  if (cssBlock && !/<style[\s>]/i.test(page)) {
    const style = "<style>" + cssBlock.code.replace(/<\/style/gi, "<\\/style") + "</style>";
    page = /<\/head>/i.test(page) ? page.replace(/<\/head>/i, style + "</head>") : style + page;
  }
  if (jsBlock && !/<script[\s>]/i.test(page)) {
    const script = "<script>" + jsBlock.code.replace(/<\/script/gi, "<\\/script") + "</script>";
    page = /<\/body>/i.test(page) ? page.replace(/<\/body>/i, script + "</body>") : page + script;
  }

  const policy = '<meta http-equiv="Content-Security-Policy" content="default-src data: blob:; img-src data: blob: https:; media-src data: blob: https:; font-src data: blob: https:; style-src \'unsafe-inline\' data: blob: https:; script-src \'unsafe-inline\' blob: https://cdn.jsdelivr.net https://cdnjs.cloudflare.com; connect-src \'none\'; form-action \'none\'; base-uri \'none\'">';
  if (/<head[^>]*>/i.test(page)) {
    if (!/Content-Security-Policy/i.test(page)) page = page.replace(/<head[^>]*>/i, tag => tag + policy);
  } else {
    page = "<!doctype html><html><head>" + policy + "</head><body>" + page + "</body></html>";
  }
  return page;
}

function renderAssistantContent(node, answer) {
  const pattern = /(?:\x60{3})([^\r\n]*)\r?\n?([\s\S]*?)(?:\x60{3})/g;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(answer)) !== null) {
    if (match.index > cursor) {
      const paragraph = document.createElement("div");
      paragraph.className = "assistant-prose";
      paragraph.textContent = answer.slice(cursor, match.index).trim();
      if (paragraph.textContent) node.appendChild(paragraph);
    }
    const language = (match[1] || "code").trim().split(/\s+/)[0] || "code";
    const codeText = match[2].replace(/^\r?\n|\r?\n$/g, "");
    const block = document.createElement("section");
    block.className = "assistant-code-block";
    const toolbar = document.createElement("div");
    toolbar.className = "assistant-code-toolbar";
    const label = document.createElement("span");
    label.textContent = language.toUpperCase();
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "code-copy-button";
    copy.textContent = "Copy code";
    copy.setAttribute("aria-label", "Copy code only");
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(codeText);
        copy.textContent = "Copied!";
      } catch (_) {
        const field = document.createElement("textarea");
        field.value = codeText;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        try { document.execCommand("copy"); copy.textContent = "Copied!"; }
        catch (_) { copy.textContent = "Copy failed"; }
        field.remove();
      }
      window.setTimeout(() => { copy.textContent = "Copy code"; }, 1600);
    });
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = codeText;
    code.className = "language-" + language.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    pre.appendChild(code);
    toolbar.append(label, copy);
    block.append(toolbar, pre);
    node.appendChild(block);
    cursor = pattern.lastIndex;
  }
  if (cursor < answer.length || !node.childNodes.length) {
    const paragraph = document.createElement("div");
    paragraph.className = "assistant-prose";
    paragraph.textContent = answer.slice(cursor).trim();
    if (paragraph.textContent) node.appendChild(paragraph);
  }
}

function addMessage(role, text) {
  const node = document.createElement("div");
  node.className = "message " + role;
  if (role === "assistant") {
    renderAssistantContent(node, text);
    const previewDocument = buildInlineCodePreview(text);
    if (previewDocument) {
      const panel = document.createElement("section");
      panel.className = "inline-code-preview";
      const heading = document.createElement("strong");
      heading.textContent = "Live Code Preview";
      const controls = document.createElement("div");
      controls.className = "inline-preview-controls";
      const previewButton = document.createElement("button");
      previewButton.type = "button";
      previewButton.className = "primary small";
      previewButton.textContent = "▶ Preview";
      previewButton.setAttribute("aria-label", "Open live code preview");
      previewButton.addEventListener("click", () => {
        const overlay = document.createElement("div");
        overlay.className = "nd-preview-overlay";
        overlay.setAttribute("role", "dialog");
        overlay.setAttribute("aria-modal", "true");
        overlay.setAttribute("aria-label", "Live code preview");
        const dialog = document.createElement("section");
        dialog.className = "nd-preview-dialog";
        const topbar = document.createElement("header");
        topbar.className = "nd-preview-topbar";
        const title = document.createElement("strong");
        title.textContent = "ND AI · Live Preview";
        const actions = document.createElement("div");
        actions.className = "nd-preview-actions";
        const runButton = document.createElement("button");
        runButton.type = "button";
        runButton.textContent = "↻ Run again";
        runButton.className = "nd-preview-run";
        const closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.textContent = "✕ Close";
        closeButton.className = "nd-preview-close";
        const frame = document.createElement("iframe");
        frame.className = "nd-preview-popup-frame";
        frame.title = "Interactive isolated preview";
        frame.setAttribute("sandbox", "allow-scripts allow-forms allow-modals allow-pointer-lock");
        frame.setAttribute("referrerpolicy", "no-referrer");
        frame.allow = "autoplay; fullscreen";
        frame.srcdoc = previewDocument;
        const close = () => {
          overlay.remove();
          document.removeEventListener("keydown", onKey);
          previewButton.focus();
        };
        const onKey = event => { if (event.key === "Escape") close(); };
        closeButton.addEventListener("click", close);
        runButton.addEventListener("click", () => { frame.srcdoc = previewDocument; });
        overlay.addEventListener("click", event => { if (event.target === overlay) close(); });
        document.addEventListener("keydown", onKey);
        actions.append(runButton, closeButton);
        topbar.append(title, actions);
        const hint = document.createElement("div");
        hint.className = "nd-preview-hint";
        hint.textContent = "Run the preview here. Use Play controls inside it for audio and video.";
        dialog.append(topbar, frame, hint);
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
        closeButton.focus();
      });
      const note = document.createElement("small");
      note.textContent = "Open an interactive popup preview. Audio and video can be played using controls inside the preview.";
      controls.appendChild(previewButton);
      panel.append(heading, controls, note);
      node.appendChild(panel);
    }
  } else {
    node.textContent = text;
  }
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

function setAttachmentPreview(kind, name, detail = "", imageData = "") {
  const tray = $("attachmentPreview");
  if (!tray) return;
  tray.replaceChildren();
  if (!kind || !name) { tray.hidden = true; return; }
  const tile = document.createElement("div");
  tile.className = "attachment-tile";
  if (kind === "image" && imageData) {
    const thumb = document.createElement("img");
    thumb.src = imageData;
    thumb.alt = "";
    tile.appendChild(thumb);
  } else {
    const glyph = document.createElement("span");
    glyph.className = "attachment-glyph";
    glyph.textContent = kind === "video" ? "▶" : "▤";
    tile.appendChild(glyph);
  }
  const meta = document.createElement("div");
  meta.className = "attachment-meta";
  const title = document.createElement("strong");
  title.textContent = name;
  const subtitle = document.createElement("small");
  subtitle.textContent = detail || (kind === "video" ? "Video attached" : kind === "image" ? "Image attached" : "File attached");
  meta.append(title, subtitle);
  tile.appendChild(meta);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "attachment-remove";
  remove.setAttribute("aria-label", "Remove attachment");
  remove.title = "Remove attachment";
  remove.textContent = "×";
  remove.addEventListener("click", () => {
    pendingFileContext = ""; pendingFileName = "";
    pendingImageData = ""; pendingImageName = "";
    pendingVideoFile = null; pendingVideoDuration = 0;
    setAttachmentPreview("", "");
    setAttachmentStatus("Attachment removed.");
  });
  tile.appendChild(remove);
  tray.appendChild(tile);
  tray.hidden = false;
}
function setAttachmentStatus(message) {
  const node = $("attachmentStatus");
  if (node) node.textContent = message;
}

$("webSearchToggle").addEventListener("click", () => {
  webSearchEnabled = !webSearchEnabled;
  $("webSearchToggle").setAttribute("aria-pressed", String(webSearchEnabled));
  $("webSearchToggle").textContent = "Live Web Search: " + (webSearchEnabled ? "On" : "Off");
  $("webSearchToggle").classList.toggle("selected", webSearchEnabled);
  setAttachmentStatus(webSearchEnabled
    ? "Live search is ON. It may use Cloudflare AI Gateway credits or your connected search-provider key."
    : "Live search is OFF. Files and images are sent only when you submit a message.");
});

const attachMenu = $("attachMenu");
const attachMenuToggle = $("attachMenuToggle");
function closeAttachMenu() {
  attachMenu.hidden = true;
  attachMenuToggle.setAttribute("aria-expanded", "false");
}
attachMenuToggle.addEventListener("click", () => {
  const opening = attachMenu.hidden;
  attachMenu.hidden = !opening;
  attachMenuToggle.setAttribute("aria-expanded", String(opening));
});
attachMenu.addEventListener("click", event => {
  const option = event.target.closest("[data-attach]");
  if (!option) return;
  closeAttachMenu();
  const target = { file: "fileInput", image: "imageInput", video: "videoInput" }[option.dataset.attach];
  if (target) $(target).click();
});
document.addEventListener("click", event => {
  if (!event.target.closest(".composer-attach")) closeAttachMenu();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeAttachMenu();
});
$("fileInput").addEventListener("change", async () => {
  const file = $("fileInput").files?.[0];
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) {
    setAttachmentStatus("File is too large. Please choose a file smaller than 10 MB.");
    $("fileInput").value = "";
    return;
  }
  setAttachmentStatus("Reading " + file.name + "…");
  try {
    let extracted = "";
    const extension = file.name.split(".").pop().toLowerCase();
    if (extension === "pdf") {
      if (!window.pdfjsLib) throw new Error("The PDF reader library did not load. Check your internet connection and try again.");
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      if (pdf.numPages > 40) throw new Error("Please choose a PDF with no more than 40 pages.");
      const pagesText = [];
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        pagesText.push(content.items.map(item => item.str || "").join(" "));
      }
      extracted = pagesText.join("\n\n");
    } else if (extension === "docx") {
      if (!window.mammoth) throw new Error("The Word document reader did not load. Check your internet connection and try again.");
      const result = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      extracted = result.value || "";
    } else if (["txt","md","csv","json","js","html","css","py","xml","log","yaml","yml"].includes(extension)) {
      extracted = await file.text();
    } else {
      throw new Error("This file type is not supported. Attach PDF, DOCX, TXT, MD, CSV, JSON or a code/text file.");
    }
    if (!extracted.trim()) throw new Error("No readable text was found in this file.");
    pendingFileContext = extracted.slice(0, 50000);
    pendingFileName = file.name;
    setAttachmentPreview("file", file.name, "Document ready to send");
    setAttachmentStatus("Attached: " + file.name + (extracted.length > 50000 ? " (first 50,000 characters only)" : "") + ". Add your question and press Send.");
  } catch (error) {
    pendingFileContext = "";
    pendingFileName = "";
    setAttachmentPreview("", "");
    setAttachmentStatus(error.message || "Could not read this file.");
  } finally {
    $("fileInput").value = "";
  }
});


$("videoInput").addEventListener("change", async () => {
  const file = $("videoInput").files?.[0];
  if (!file) return;
  if (!file.type.startsWith("video/")) {
    setAttachmentStatus("Please choose a supported video file.");
    $("videoInput").value = "";
    return;
  }
  if (file.size > 100 * 1024 * 1024) {
    setAttachmentStatus("This video is larger than 100 MB. Choose a smaller video to avoid browser memory problems.");
    $("videoInput").value = "";
    return;
  }
  pendingVideoFile = file;
  setAttachmentPreview("video", file.name, "Video · ready to edit");
  pendingVideoDuration = await new Promise(resolve => {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => { const duration = probe.duration || 0; URL.revokeObjectURL(probe.src); resolve(duration); };
    probe.onerror = () => resolve(0);
    probe.src = URL.createObjectURL(file);
  });
  setAttachmentStatus("Video attached: " + file.name + " · " + (pendingVideoDuration ? pendingVideoDuration.toFixed(1) + " seconds" : "duration unavailable") + ". Tell ND AI what edit you want, then press Send. The video stays on this device.");
  $("videoInput").value = "";
});

$("imageInput").addEventListener("change", async () => {
  const file = $("imageInput").files?.[0];
  if (!file) return;
  if (!["image/png","image/jpeg","image/webp"].includes(file.type)) {
    setAttachmentStatus("Please choose a PNG, JPEG or WebP image.");
    $("imageInput").value = "";
    return;
  }
  if (file.size > 4 * 1024 * 1024) {
    setAttachmentStatus("Image is too large. Please choose an image smaller than 4 MB.");
    $("imageInput").value = "";
    return;
  }
  try {
    pendingImageData = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Could not read this image."));
      reader.readAsDataURL(file);
    });
    pendingImageName = file.name;
    setAttachmentPreview("image", file.name, "Image ready to send", pendingImageData);
    setAttachmentStatus("Image attached: " + file.name + ". Add a question and press Send to ask ND AI about it.");
  } catch (error) {
    pendingImageData = "";
    pendingImageName = "";
    setAttachmentPreview("", "");
    setAttachmentStatus(error.message);
  } finally {
    $("imageInput").value = "";
  }
});

$("voiceInput").addEventListener("click", () => {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    setAttachmentStatus("Voice typing is not supported in this browser. Try the latest Chrome version.");
    return;
  }
  const recognition = new SpeechRecognition();
  recognition.lang = "si-LK";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  $("voiceInput").disabled = true;
  $("voiceInput").textContent = "Listening…";
  recognition.onresult = event => {
    const transcript = event.results?.[0]?.[0]?.transcript || "";
    $("chatInput").value = ($("chatInput").value + " " + transcript).trim();
    $("chatInput").focus();
  };
  recognition.onerror = () => setAttachmentStatus("Voice input could not start. Check microphone permission and try again.");
  recognition.onend = () => {
    $("voiceInput").disabled = false;
    $("voiceInput").textContent = "Voice Input";
  };
  try { recognition.start(); } catch (_) {
    $("voiceInput").disabled = false;
    $("voiceInput").textContent = "Voice Input";
    setAttachmentStatus("Voice input is already active or unavailable.");
  }
});

$("speakLatest").addEventListener("click", () => {
  const conversation = currentConversation();
  const answer = conversation?.messages?.slice().reverse().find(message => message.role === "assistant")?.content;
  if (!answer) {
    setAttachmentStatus("There is no AI answer to read yet.");
    return;
  }
  if (!("speechSynthesis" in window)) {
    setAttachmentStatus("Speech playback is not supported in this browser.");
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(answer);
  utterance.lang = /[\u0D80-\u0DFF]/.test(answer) ? "si-LK" : "en-US";
  window.speechSynthesis.speak(utterance);
});

function addSourceLinks(parent, sources) {
  if (!Array.isArray(sources) || !sources.length) return;
  const wrap = document.createElement("div");
  wrap.className = "source-list";
  const heading = document.createElement("strong");
  heading.textContent = "Sources";
  wrap.appendChild(heading);
  sources.forEach((source, index) => {
    const link = document.createElement("a");
    link.href = source.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "[" + (index + 1) + "] " + (source.title || source.url);
    wrap.appendChild(link);
  });
  parent.appendChild(wrap);
}

$("loadLastCode").addEventListener("click", () => {
  const conversation = currentConversation();
  const latest = conversation?.messages?.slice().reverse().find(message => message.role === "assistant")?.content || "";
  const match = latest.match(/```(html|css|js|javascript|json|text)?\s*([\s\S]*?)```/i);
  if (!match) {
    setAttachmentStatus("No fenced code block was found in the latest ND AI answer. Ask ND AI to return code inside a code block.");
    return;
  }
  const type = (match[1] || "html").toLowerCase();
  $("codeLanguage").value = type === "js" ? "javascript" : (["html","css","javascript","json","text"].includes(type) ? type : "text");
  $("codeEditor").value = match[2].trim();
  setAttachmentStatus("Latest AI code loaded into Code Studio.");
});

$("previewCode").addEventListener("click", () => {
  const source = $("codeEditor").value;
  const type = $("codeLanguage").value;
  let documentContent = source;
  if (type === "css") documentContent = "<!doctype html><html><head><style>" + source + "</style></head><body><h2>CSS Preview</h2><p>Preview content</p></body></html>";
  else if (type === "javascript") documentContent = "<!doctype html><html><body><pre id='output'></pre><script>try{document.getElementById('output').textContent=(function(){ " + source.replace(/<\/script/gi,"<\\/script") + " })()}catch(e){document.getElementById('output').textContent=e.message}</script></body></html>";
  else if (type === "json") {
    try { documentContent = "<!doctype html><html><body><pre>" + JSON.stringify(JSON.parse(source), null, 2).replace(/[&<>]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[ch])) + "</pre></body></html>"; }
    catch (error) { setAttachmentStatus("JSON error: " + error.message); return; }
  } else if (type === "text") documentContent = "<!doctype html><html><body><pre>" + source.replace(/[&<>]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[ch])) + "</pre></body></html>";
  $("codePreview").srcdoc = documentContent;
  setAttachmentStatus("Code preview updated in the isolated preview frame.");
});

$("downloadCode").addEventListener("click", () => {
  const code = $("codeEditor").value;
  if (!code.trim()) { setAttachmentStatus("There is no code to download."); return; }
  const extension = { html: "html", css: "css", javascript: "js", json: "json", text: "txt" }[$("codeLanguage").value] || "txt";
  const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "nd-ai-code." + extension;
  anchor.click();
  URL.revokeObjectURL(url);
});

$("createTaskPlan").addEventListener("click", async () => {
  const prompt = $("taskPrompt").value.trim();
  if (!prompt) { $("taskError").textContent = "Please describe what you would like to plan."; return; }
  $("taskError").textContent = "Creating your plan…";
  $("taskPlan").hidden = true;
  $("createTaskPlan").disabled = true;
  try {
    const result = await ndChat([{ role: "user", content: "Create a safe, practical step-by-step plan for this goal. Give 5 to 10 short numbered steps, include any prerequisites, and clearly mark steps that need adult or professional approval. Do not claim to perform actions. Goal: " + prompt }], getPersonalMemory());
    const answer = result.response || result.result || "";
    const lines = answer.split("\n").map(line => line.trim()).filter(Boolean);
    const taskLines = lines.filter(line => /^(\d+[.)]|[-*]|\[[ xX]\])\s+/.test(line));
    const items = taskLines.length ? taskLines : lines.filter(line => line.length > 12);
    const panel = $("taskPlan");
    panel.replaceChildren();
    const heading = document.createElement("h3");
    heading.textContent = "Your Plan";
    panel.appendChild(heading);
    items.slice(0, 15).forEach(line => {
      const label = document.createElement("label");
      label.className = "task-item";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      const span = document.createElement("span");
      span.textContent = line.replace(/^(\d+[.)]|[-*]|\[[ xX]\])\s+/, "");
      label.append(checkbox, span);
      panel.appendChild(label);
    });
    if (!items.length) {
      const p = document.createElement("p");
      p.textContent = answer || "ND AI did not return a plan. Please try again.";
      panel.appendChild(p);
    }
    $("taskPlan").hidden = false;
    $("taskError").textContent = "";
  } catch (error) {
    $("taskError").textContent = error.message || "Could not create a task plan.";
  } finally {
    $("createTaskPlan").disabled = false;
  }
});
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

$("liveAgentButton")?.addEventListener("click", () => {
  $("chatInput").value = "Live Agent";
  if ($("chatForm").requestSubmit) $("chatForm").requestSubmit();
});

// Enter sends the message; Shift+Enter inserts a new line.
$("chatInput").addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!isSending && $("chatForm").requestSubmit) $("chatForm").requestSubmit();
});



// Share a read-only snapshot of the current conversation in the URL hash.
// The URL contains the conversation itself; anyone with the link can read it.
function encodeShareData(value){
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  let binary=""; for(let i=0;i<bytes.length;i+=0x8000) binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function decodeShareData(value){
  const base=value.replace(/-/g,"+").replace(/_/g,"/");
  const binary=atob(base+"=".repeat((4-base.length%4)%4));
  const bytes=Uint8Array.from(binary,ch=>ch.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
function loadSharedConversation(){
  const match=location.hash.match(/(?:^#|&)share=([A-Za-z0-9_-]+)/);
  if(!match)return;
  try{
    const data=decodeShareData(match[1]);
    if(!data||!Array.isArray(data.messages)||data.messages.length>80)return;
    const safe=data.messages.filter(m=>m&&["user","assistant"].includes(m.role)&&typeof m.content==="string")
      .map(m=>({role:m.role,content:m.content.slice(0,12000)}));
    if(!safe.length)return;
    const shared={id:"shared-"+Date.now(),title:"Shared conversation",messages:safe,updatedAt:Date.now()};
    conversations=[shared,...conversations.filter(c=>c.id!==shared.id)];
    activeConversationId=shared.id;
    renderHistory();renderConversation();
    setAttachmentStatus("Viewing a shared, read-only conversation. It has not been saved to your account.");
  }catch(_){setAttachmentStatus("This shared chat link is invalid or has been shortened.");}
}
$("shareChat").addEventListener("click",async()=>{
  const c=currentConversation();
  if(!c?.messages?.length){setAttachmentStatus("There is no conversation to share yet.");return;}
  try{
    const encoded=encodeShareData({messages:c.messages.slice(-80).map(m=>({role:m.role,content:String(m.content||"").slice(0,12000)}))});
    const url=location.href.split("#")[0]+"#share="+encoded;
    if(url.length>12000){setAttachmentStatus("This conversation is too large for a direct share link. Share a shorter chat.");return;}
    await navigator.clipboard.writeText(url);
    setAttachmentStatus("Share link copied. Anyone with this link can read the included conversation.");
  }catch(_){setAttachmentStatus("Could not copy the share link. Check clipboard permission.");}
});
loadSharedConversation();

function parseQuizPayload(raw){
  const fence=String.fromCharCode(96).repeat(3);
  const match=raw.match(new RegExp(fence+"(?:json)?\\s*([\\s\\S]*?)"+fence,"i"));
  const candidate=match?match[1]:raw;
  const start=candidate.indexOf("{"),end=candidate.lastIndexOf("}");
  if(start<0||end<=start)return null;
  try{
    const data=JSON.parse(candidate.slice(start,end+1));
    if(!Array.isArray(data.questions)||!data.questions.length||data.questions.length>12)return null;
    const questions=data.questions.filter(q=>typeof q.question==="string"&&Array.isArray(q.options)&&q.options.length>=2&&q.options.length<=4);
    return questions.length?{title:String(data.title||"Quick Study Quiz"),questions}:null;
  }catch(_){return null;}
}
function renderStudyQuiz(parent,payload){
  const card=document.createElement("section");card.className="study-quiz";
  const title=document.createElement("h3");title.textContent=payload.title;card.appendChild(title);
  const states=[];
  payload.questions.forEach((q,index)=>{
    const section=document.createElement("div");section.className="study-question";
    const prompt=document.createElement("p");prompt.textContent=(index+1)+". "+q.question;section.appendChild(prompt);
    const group="nd-study-"+Date.now()+"-"+index;
    const correct=String(q.answer??q.correct_answer??"");
    q.options.forEach((option,optIndex)=>{
      const value=typeof option==="string"?option:String(option.value??option.label??option.text??"");
      const label=document.createElement("label");label.className="study-option";
      const radio=document.createElement("input");radio.type="radio";radio.name=group;radio.value=value;
      const span=document.createElement("span");span.textContent=value;
      label.append(radio,span);section.appendChild(label);
    });
    const feedback=document.createElement("p");feedback.className="study-feedback";section.appendChild(feedback);
    states.push({section,feedback,correct,explanation:String(q.explanation||q.feedback||"")});
    card.appendChild(section);
  });
  const submit=document.createElement("button");submit.type="button";submit.className="primary";submit.textContent="Check Answers";
  const score=document.createElement("p");score.className="study-score";
  submit.addEventListener("click",()=>{
    let points=0;
    states.forEach((state,index)=>{
      const selected=state.section.querySelector("input:checked");
      const ok=Boolean(selected&&state.correct&&selected.value.trim().toLowerCase()===state.correct.trim().toLowerCase());
      if(ok)points++;
      state.feedback.textContent=(ok?"Correct. ":"Not quite. Answer: "+state.correct+". ")+state.explanation;
    });
    score.textContent="Your score: "+points+" / "+states.length;
  });
  card.append(submit,score);parent.appendChild(card);
}
function isStudyQuizRequest(value){
  return /\b(quiz|mcq|multiple.choice|test me|make questions|study mode)\b|ප්‍රශ්නාවලිය|බහුවරණ|ප්‍රශ්න ටිකක්|ලකුණු ලබාගන්න/i.test(value||"");
}

// Sketch drawing: image is interpreted by the existing vision route, then
// its description is used with the existing text-to-image generation route.
(function initSketchPad(){
  const canvas=$("sketchCanvas");if(!canvas)return;
  const ctx=canvas.getContext("2d");let drawing=false;
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.strokeStyle="#172033";ctx.lineCap="round";ctx.lineJoin="round";
  function point(event){const r=canvas.getBoundingClientRect();return{x:(event.clientX-r.left)*canvas.width/r.width,y:(event.clientY-r.top)*canvas.height/r.height};}
  canvas.addEventListener("pointerdown",event=>{drawing=true;canvas.setPointerCapture(event.pointerId);const p=point(event);ctx.beginPath();ctx.moveTo(p.x,p.y);});
  canvas.addEventListener("pointermove",event=>{if(!drawing)return;const p=point(event);ctx.lineWidth=Number($("sketchBrush").value)||8;ctx.lineTo(p.x,p.y);ctx.stroke();});
  const stop=()=>{drawing=false;ctx.closePath();};canvas.addEventListener("pointerup",stop);canvas.addEventListener("pointercancel",stop);
  $("clearSketch").addEventListener("click",()=>{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);});
  $("makeSketchImage").addEventListener("click",async()=>{
    const button=$("makeSketchImage"),error=$("sketchError"),prompt=$("sketchPrompt").value.trim();
    error.textContent="";$("sketchResult").hidden=true;button.disabled=true;button.textContent="Reading sketch…";
    try{
      const data=canvas.toDataURL("image/png");
      const vision=await ndVision([],"Describe the drawing's objects, layout, shapes and intended scene. Do not add unrelated elements. User's desired style: "+(prompt||"polished 3D illustration")+". Return a concise image-generation prompt.",data);
      const description=String(vision.response||"A polished 3D illustration based on the supplied sketch.");
      button.textContent="Creating image…";
      const generated=await ndGenerateImage("Create a high-quality image that follows this sketch composition: "+description+". Preserve the main shapes and layout. Style: "+(prompt||"polished 3D illustration")+".");
      $("sketchGeneratedImage").src=generated.image;$("saveSketchImage").href=generated.image;$("sketchResult").hidden=false;
    }catch(err){error.textContent=err.message||"Could not create an image from this sketch.";}
    finally{button.disabled=false;button.textContent="Create Image from Sketch";}
  });
})();


async function ndLoadFfmpeg() {
  if (ndFfmpegReady) return ndFfmpegInstance;
  setAttachmentStatus("Loading the local video editing engine for the first time…");
  const { FFmpeg } = await import("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js");
  const { toBlobURL } = await import("https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js");
  ndFfmpegInstance = new FFmpeg();
  ndFfmpegInstance.on("progress", ({ progress }) => {
    setAttachmentStatus("Editing video on this device… " + Math.round(Math.max(0, Math.min(1, progress)) * 100) + "%");
  });
  const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd";
  await ndFfmpegInstance.load({
    classWorkerURL: await toBlobURL("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/worker.js", "text/javascript"),
    coreURL: await toBlobURL(base + "/ffmpeg-core.js", "text/javascript"),
    wasmURL: await toBlobURL(base + "/ffmpeg-core.wasm", "application/wasm")
  });
  ndFfmpegReady = true;
  return ndFfmpegInstance;
}
function ndParseVideoPlan(raw) {
  const cleaned = String(raw || "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const first = cleaned.indexOf("{"), last = cleaned.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("ND AI could not create a valid video edit plan. Please describe the edit more clearly.");
  const plan = JSON.parse(cleaned.slice(first, last + 1));
  const allowed = ["trim", "compress", "mute", "extract_audio", "convert_mp4", "speed"];
  if (!allowed.includes(plan.operation)) throw new Error("This video edit is not supported yet. Try trim, compress, mute, audio extraction, MP4 conversion or speed change.");
  return plan;
}
async function ndRenderEditedVideo(file, plan, messageNode) {
  const ff = await ndLoadFfmpeg();
  const ext = (file.name.match(/\.([a-z0-9]{2,5})$/i)?.[1] || "mp4").toLowerCase().replace(/[^a-z0-9]/g, "");
  const input = "nd-source-" + ext;
  let output = "nd-edited-video.mp4";
  const args = ["-i", input];
  if (plan.operation === "trim") {
    const start = Math.max(0, Number(plan.start_seconds) || 0);
    const end = Number(plan.end_seconds);
    if (!Number.isFinite(end) || end <= start || (pendingVideoDuration && end > pendingVideoDuration + 0.5)) throw new Error("ND AI's trim times are invalid for this video. Please specify valid start and end seconds.");
    output = "nd-trimmed-video.mp4";
    args.unshift("-ss", String(start));
    args.push("-t", String(end - start), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", output);
  } else if (plan.operation === "compress") {
    const crf = Math.min(35, Math.max(25, Number(plan.quality) || 30));
    output = "nd-compressed-video.mp4";
    args.push("-c:v", "libx264", "-preset", "ultrafast", "-crf", String(crf), "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", output);
  } else if (plan.operation === "mute") {
    output = "nd-muted-video.mp4";
    args.push("-c:v", "copy", "-an", output);
  } else if (plan.operation === "extract_audio") {
    output = "nd-extracted-audio.mp3";
    args.push("-vn", "-codec:a", "libmp3lame", "-q:a", "2", output);
  } else if (plan.operation === "convert_mp4") {
    output = "nd-converted-video.mp4";
    args.push("-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", output);
  } else if (plan.operation === "speed") {
    const speed = Math.min(4, Math.max(0.25, Number(plan.speed) || 1.5));
    output = "nd-speed-video.mp4";
    args.push("-filter:v", "setpts=" + (1 / speed).toFixed(4) + "*PTS", "-filter:a", "atempo=" + speed, "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23", "-c:a", "aac", output);
  }
  setAttachmentStatus("Preparing video for local editing…");
  await ff.writeFile(input, new Uint8Array(await file.arrayBuffer()));
  const exitCode = await ff.exec([...args.slice(0, args.length - 1), output]);
  if (exitCode !== 0) throw new Error("FFmpeg could not edit this video. Try a smaller file or a different format.");
  const data = await ff.readFile(output);
  const isAudio = output.endsWith(".mp3");
  const blob = new Blob([data.buffer], { type: isAudio ? "audio/mpeg" : "video/mp4" });
  const url = URL.createObjectURL(blob);
  const wrap = document.createElement("div");
  wrap.className = "video-edit-result";
  wrap.style.cssText = "margin-top:14px;padding:14px;border:1px solid #405b89;border-radius:13px;background:#0b1427";
  const title = document.createElement("strong");
  title.textContent = "Edited file ready";
  wrap.appendChild(title);
  const media = document.createElement(isAudio ? "audio" : "video");
  media.controls = true; media.src = url; media.style.cssText = "display:block;width:100%;max-height:360px;margin-top:10px";
  wrap.appendChild(media);
  const link = document.createElement("a");
  link.href = url; link.download = output; link.textContent = "↓ Download " + output;
  link.style.cssText = "display:inline-block;margin-top:12px;color:#8de8ff;font-weight:700";
  wrap.appendChild(link);
  messageNode.appendChild(wrap);
  return output;
}

$("chatForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (isSending) return;
  const text = $("chatInput").value.trim();
  if (!text && !pendingFileContext && !pendingImageData && !pendingVideoFile) return;
  let conversation = currentConversation();
  if (!conversation) { makeConversation(); conversation = currentConversation(); }
  const displayText = text || (pendingVideoFile ? "Please edit the attached video." : (pendingImageData ? "Please describe the attached image." : "Please read and summarize the attached file."));
  $("chatInput").value = "";
  conversation.messages.push({ role: "user", content: displayText });
  if (conversation.title === "New chat") {
    conversation.title = displayText.length > 34 ? displayText.slice(0, 34) + "…" : displayText;
  }
  conversation.updatedAt = Date.now();
  persistConversations();
  renderHistory();
  addMessage("user", displayText);
  const pending = addMessage("assistant", "Thinking…");
  isSending = true;
  $("chatInput").disabled = true;
  $("newChat").disabled = true;
  try {
    const messages = conversation.messages.slice(-12);
    const wantsLiveAgent = /\b(live\s*agent|human\s*agent|talk\s*to\s*(a\s*)?(person|human|agent)|customer\s*support)\b|සජීවී\s*නියෝජිත|නියෝජිතයෙක්\s*සමඟ|මනුෂ්‍ය\s*සහාය/i.test(displayText);
    const activeSupportKey = authSession?.user?.id ? "nd-ai-support-conversation:" + authSession.user.id : "";
    const activeSupportId = activeSupportKey ? localStorage.getItem(activeSupportKey) : "";
    if (wantsLiveAgent || activeSupportId) {
      if (!authSession?.access_token) {
        pending.textContent = "Live Agent සම්බන්ධ කරගැනීමට පළමුව ND AI ගිණුමට Sign in වන්න.";
      } else {
        const response = await fetch(ND_AI_API + "/api/support/request", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + authSession.access_token },
          body: JSON.stringify({ channel: window.ndAI?.isDesktop === true ? "exe" : "web", message: displayText })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Live Agent request failed.");
        pending.textContent = "ඔබගේ පණිවිඩය Live Agent වෙත යොමු කළා. Agent පිළිතුර ලැබෙන තුරු මෙහි රැඳී සිටින්න.";
        pending.dataset.supportConversationId = result.conversation_id;
        if (activeSupportKey) localStorage.setItem(activeSupportKey, result.conversation_id);
        startSupportReplyPolling(result.conversation_id);
      }
      conversation.messages.push({ role: "assistant", content: pending.textContent });
      conversation.updatedAt = Date.now();
      persistConversations();
      return;
    }
    const creatorQuestion = /\b(who (made|created|developed)|who is (the )?(creator|founder)|creator of|founder of|creator|founder|made by|developed by)\b|නිර්මාතෘ|නිර්මාණකරු|කවුද හැදුවේ|කවුද නිර්මාණය කළේ|හදලා තියෙන්නේ කවුද/i.test(text);
    const internalsQuestion = /\b(show|reveal|give|print|tell me)\b.{0,35}\b(api key|password|access token|secret|private source code|credentials|environment variables)\b|\b(api key|password|access token|secret key|private credentials)\b|රහස්‍ය (කේත|තොරතුරු)|මුරපද|api key|access token/i.test(text);
    let answer;
    if (creatorQuestion) {
      answer = /[a-z]/i.test(text) && !/[\u0D80-\u0DFF]/.test(text)
        ? "ND AI was created by ND TOOLS. The founder of ND TOOLS is Nethuja Dinsada."
        : "ND AI නිර්මාණය කළේ ND TOOLS විසිනි. ND TOOLS හි නිර්මාතෘ Nethuja Dinsada යි.";
    } else if (internalsQuestion) {
      answer = /[a-z]/i.test(text) && !/[\u0D80-\u0DFF]/.test(text)
        ? "ND AI does not share private source code, internal implementation details, or information about its underlying AI providers and models."
        : "ND AI හි පෞද්ගලික source code, අභ්‍යන්තර තාක්ෂණික විස්තර හෝ භාවිතා කරන AI සේවා/මාදිලි පිළිබඳ තොරතුරු ප්‍රසිද්ධ කරන්නේ නැහැ.";
    } else if (pendingImageData) {
      const prompt = text || "Please describe this image and explain any visible text.";
      const contextPrompt = pendingFileContext
        ? prompt + "\n\nAttached document (" + pendingFileName + "):\n" + pendingFileContext.slice(0, 20000)
        : prompt;
      const result = await ndVision(messages, contextPrompt, pendingImageData);
      answer = result.response || "ND AI could not read the image.";
      pendingFileContext = "";
      pendingFileName = "";
      pendingImageData = "";
      pendingImageName = "";
      setAttachmentStatus("Image analysis completed. Attach another file or image when needed.");

    } else if (pendingVideoFile) {
      const videoFile = pendingVideoFile;
      var videoFileForRender = videoFile;
      const videoDuration = pendingVideoDuration;
      const planPrompt = [
        "You are ND AI's video editing planner. The uploaded video remains on the user's device; you cannot directly inspect its frames.",
        "Convert the user's natural-language editing request into ONE safe FFmpeg edit plan. Return ONLY valid JSON, no markdown and no explanation.",
        "Allowed JSON operations: trim {operation:'trim',start_seconds:number,end_seconds:number}; compress {operation:'compress',quality:number 25-35}; mute {operation:'mute'}; extract_audio {operation:'extract_audio'}; convert_mp4 {operation:'convert_mp4'}; speed {operation:'speed',speed:number 0.25-4}.",
        "Use trim only when the user requests a segment. If user asks to remove audio, choose mute. If they ask to get audio only, choose extract_audio. If they ask to make the video smaller, choose compress. If unclear, default to convert_mp4.",
        "Never claim visual edits such as object removal, face changes, AI effects, captions, stabilization or color grading are supported. If requested, choose convert_mp4 only and explain the current supported operations in a separate field named note.",
        "Video file: " + videoFile.name + ". Duration seconds: " + (videoDuration || "unknown") + ".",
        "User request: " + (text || "Convert this video to MP4.")
      ].join("\n");
      const planResult = await ndChat([{ role: "user", content: planPrompt }], getPersonalMemory(), { webSearch: false });
      const plan = ndParseVideoPlan(planResult.response || planResult.result || "");
      answer = "I prepared the edit plan: " + plan.operation.replace(/_/g, " ") + ". The video is processed locally in your browser; it is not uploaded to ND AI.";
      pendingFileContext = ""; pendingFileName = "";
      pendingImageData = ""; pendingImageName = "";
      setAttachmentStatus("ND AI prepared the edit. Processing the video on this device…");
      var ndVideoPlan = plan;
    } else if (isStudyQuizRequest(text)) {
      const notes = pendingFileContext ? "\n\nStudy notes:\n" + pendingFileContext.slice(0,30000) : "";
      const quizPrompt = "Create an interactive multiple-choice study quiz from the user's study notes. Return ONLY valid JSON with this shape: {\"title\":string,\"questions\":[{\"question\":string,\"options\":[string,string,string,string],\"answer\":string,\"explanation\":string}]}. Make 5 questions unless the user asks for a different count; use only facts in the notes when notes are supplied. Keep the answer exact and one of the options. User request: " + text + notes;
      const result = await ndChat([{role:"user",content:quizPrompt}], getPersonalMemory(), {webSearch:false});
      answer = result.response || result.result || "";
      var ndStudyQuiz = parseQuizPayload(answer);
      if (!ndStudyQuiz) answer = "I couldn't build the quiz in the required format. Please ask again or provide clearer study notes.\n\n" + answer;
      if (pendingFileContext) { pendingFileContext = ""; pendingFileName = ""; }
    } else {
      const result = await ndChat(messages, getPersonalMemory(), {
        webSearch: webSearchEnabled,
        fileContext: pendingFileContext ? "Attached file: " + pendingFileName + "\n\n" + pendingFileContext : ""
      });
      answer = result.response || result.result || "The AI returned an empty response.";
      if (result.web_search_warning) answer += "\n\n" + result.web_search_warning;
      var ndAiSources = result.sources || [];
      if (pendingFileContext) {
        pendingFileContext = "";
        pendingFileName = "";
        setAttachmentStatus("File analysis completed. Attach another file when needed.");
      }
    }
    // Re-render the completed assistant message through addMessage().
    // Updating the temporary "Thinking…" node with textContent skips code
    // rendering and therefore prevents the Preview button from being created.
    pending.remove();
    const completedMessage = addMessage("assistant", answer);
    if (typeof ndStudyQuiz !== "undefined" && ndStudyQuiz) renderStudyQuiz(completedMessage, ndStudyQuiz);
    if (typeof ndVideoPlan !== "undefined" && ndVideoPlan) { await ndRenderEditedVideo(videoFileForRender, ndVideoPlan, completedMessage); pendingVideoFile = null; pendingVideoDuration = 0; setAttachmentPreview("", ""); setAttachmentStatus("Video edit completed. Preview or download the exported file."); }
    if (typeof ndAiSources !== "undefined") addSourceLinks(completedMessage, ndAiSources);
    conversation.messages.push({ role: "assistant", content: answer });
    conversation.updatedAt = Date.now();
    persistConversations();
    renderHistory();
  } catch (error) {
    pending.remove();
    conversation.messages.pop();
    persistConversations();
    addMessage("assistant", "Error: " + (error.message || "Could not reach ND AI."));
    if (pendingFileContext || pendingImageData || pendingVideoFile) setAttachmentStatus("Attachment kept. Fix the error, then press Send again.");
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
const AUTH_SESSION_STORAGE_KEY = "nd-ai-auth-session-v1";
let authEmailPending = "";

// Web uses browser storage; Windows keeps using its native secure session bridge.
async function persistAuthSession() {
  const serialized = JSON.stringify(authSession);
  if (typeof window.ndAI?.setAuthSession === "function") {
    await window.ndAI.setAuthSession(serialized);
  } else {
    localStorage.setItem(AUTH_SESSION_STORAGE_KEY, serialized);
  }
}
async function readAuthSession() {
  if (typeof window.ndAI?.getAuthSession === "function") {
    return await window.ndAI.getAuthSession();
  }
  return localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
}
async function clearStoredAuthSession() {
  if (typeof window.ndAI?.clearAuthSession === "function") {
    await window.ndAI.clearAuthSession();
  }
  try { localStorage.removeItem(AUTH_SESSION_STORAGE_KEY); } catch (_) {}
}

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
    await persistAuthSession();
    return true;
  } catch (_) {
    authSession = null;
    await clearStoredAuthSession();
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
  await persistAuthSession();
  authEmailPending = "";
  updateAccountUI();
  accountMessage("Signed in. Loading your private cloud chats and memory…");
  await loadCloudData();
  const supportKey = "nd-ai-support-conversation:" + authSession.user.id;
  const activeSupportId = localStorage.getItem(supportKey);
  if (activeSupportId) startSupportReplyPolling(activeSupportId);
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
  await clearStoredAuthSession();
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
    const saved = await readAuthSession();
    if (saved) {
      authSession = JSON.parse(saved);
      if (!authSession.access_token || !authSession.refresh_token) throw new Error("Invalid saved session");
      if (new Date((authSession.expires_at || 0) * 1000).getTime() < Date.now() + 60000) await refreshAuthSession();
      if (authSession) activateAccountStorage(authSession.user.id);
      updateAccountUI();
      if (authSession) {
        await loadCloudData();
        const supportKey = "nd-ai-support-conversation:" + authSession.user.id;
        const activeSupportId = localStorage.getItem(supportKey);
        if (activeSupportId) startSupportReplyPolling(activeSupportId);
        accountMessage("Your account is connected and your data is synced.");
      }
    } else updateAccountUI();
  } catch (error) {
    authSession = null;
    await clearStoredAuthSession();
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


/* Persistent appearance preferences: theme and custom accent are local to this device. */
(function initThemeControls(){
  const root=document.documentElement;
  const themeSelect=$("themeSelect");
  const accentPicker=$("accentColor");
  if(!themeSelect||!accentPicker)return;
  const allowedThemes=["dark","light","midnight","matrix"];
  let savedTheme="dark",savedAccent="";
  try{savedTheme=localStorage.getItem("nd-ai-theme-v1")||"dark";savedAccent=localStorage.getItem("nd-ai-accent-v1")||"";}catch(_){}
  if(!allowedThemes.includes(savedTheme))savedTheme="dark";
  function applyTheme(theme){
    const next=allowedThemes.includes(theme)?theme:"dark";
    root.dataset.theme=next;
    themeSelect.value=next;
    try{localStorage.setItem("nd-ai-theme-v1",next);}catch(_){}
  }
  function applyAccent(value){
    const valid=/^#[0-9a-f]{6}$/i.test(value);
    const accent=valid?value:(root.dataset.theme==="matrix"?"#39e875":"#7666ff");
    root.style.setProperty("--user-accent",accent);
    accentPicker.value=accent;
    try{if(valid)localStorage.setItem("nd-ai-accent-v1",accent);else localStorage.removeItem("nd-ai-accent-v1");}catch(_){}
  }
  applyTheme(savedTheme);
  applyAccent(savedAccent);
  themeSelect.addEventListener("change",()=>{applyTheme(themeSelect.value);if(themeSelect.value==="matrix"&&!savedAccent)applyAccent("#39e875");});
  accentPicker.addEventListener("input",()=>applyAccent(accentPicker.value));
})();
