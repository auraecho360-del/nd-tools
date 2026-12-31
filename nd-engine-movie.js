const ND_API = "https://nd-tools2.auraecho360.workers.dev";
const $ = (id) => document.getElementById(id);
const state = {
  plan: null,
  brief: null,
  briefChoices: [],
  popupChoices: null,
  autoMovieAfterPopup: false,
  autoMovieArmed: false,
  autoMovieRunning: false,
  popupOpened: false,
  enhancing: false,
  voices: [],
  characterImages: new Map(),
  voiceAssignments: new Map(),
  ffmpeg: null,
  finalUrl: null,
  isGenerating: false,
  signedIn: false,
  servicesReady: false
};

let authSessionCache = undefined;
let authReadPromise = null;

async function readAuthSession() {
  if (authSessionCache !== undefined) return authSessionCache;
  if (!authReadPromise) {
    authReadPromise = (async () => {
      try {
        let saved = null;
        if (typeof window.ndAI?.getAuthSession === "function") {
          saved = await window.ndAI.getAuthSession();
        } else {
          saved = localStorage.getItem("nd-ai-auth-session-v1");
        }
        const session = typeof saved === "string" ? JSON.parse(saved) : saved;
        authSessionCache = session?.access_token && session?.refresh_token ? session : null;
      } catch (_) {
        authSessionCache = null;
      }
      return authSessionCache;
    })();
  }
  return authReadPromise;
}

async function saveAuthSession(session) {
  const encoded = JSON.stringify(session);
  if (typeof window.ndAI?.setAuthSession === "function") {
    await window.ndAI.setAuthSession(encoded);
  } else {
    localStorage.setItem("nd-ai-auth-session-v1", encoded);
  }
  authSessionCache = session;
  authReadPromise = Promise.resolve(session);
}

async function clearAuthSession() {
  try {
    if (typeof window.ndAI?.clearAuthSession === "function") {
      await window.ndAI.clearAuthSession();
    } else {
      localStorage.removeItem("nd-ai-auth-session-v1");
    }
  } catch (_) {}
  authSessionCache = null;
  authReadPromise = Promise.resolve(null);
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) {
    authSessionCache = undefined;
    authReadPromise = null;
    checkServices();
  }
});

async function refreshAuthSession(session) {
  const config = window.ND_SUPABASE_CONFIG || {};
  if (!config.url || !config.anonKey || !session?.refresh_token) return null;
  try {
    const response = await fetch(config.url.replace(/\/$/, "") + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: { apikey: config.anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    const refreshed = await response.json().catch(() => ({}));
    if (!response.ok || !refreshed.access_token || !refreshed.refresh_token) {
      await clearAuthSession();
      return null;
    }
    if (!refreshed.expires_at) {
      refreshed.expires_at = Math.floor(Date.now() / 1000) + Number(refreshed.expires_in || 3600);
    }
    await saveAuthSession(refreshed);
    return refreshed;
  } catch (_) {
    return null;
  }
}

async function getValidAuthSession(forceRefresh = false) {
  let session = await readAuthSession();
  if (!session?.access_token) return null;
  const expiresAt = Number(session.expires_at || 0);
  if (forceRefresh || (expiresAt > 0 && expiresAt * 1000 < Date.now() + 60000)) {
    session = await refreshAuthSession(session);
  }
  return session?.access_token ? session : null;
}

function updatePlanButton() {
  const locked = !state.signedIn || !state.servicesReady || !$("planConsent").checked || state.isGenerating || state.enhancing;
  for (const id of ["createPlanBtn", "enhancePromptBtn"]) {
    const button = $(id);
    if (button) button.disabled = locked;
  }
  const buildBtn = $("buildPlanFromBriefBtn");
  if (buildBtn) buildBtn.disabled = !state.brief || locked;
  const retryBtn = $("editSmartBriefBtn");
  if (retryBtn) retryBtn.disabled = !state.brief || state.enhancing || state.isGenerating;
}

function status(node, message, kind = "") {
  if (!node) return;
  node.textContent = message || "";
  node.className = "status-line" + (kind ? " " + kind : "");
}
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function setProgress(percent, label) {
  const p = Math.max(0, Math.min(100, Math.round(percent)));
  $("progressBar").style.width = p + "%";
  $("progressPercent").textContent = p + "%";
  $("progressLabel").textContent = label;
}
function logProgress(message, kind = "") {
  const row = document.createElement("div");
  row.className = "log-entry" + (kind ? " " + kind : "");
  row.textContent = message;
  $("progressLog").prepend(row);
}
function reveal(id) { $(id).hidden = false; }
function hide(id) { $(id).hidden = true; }

async function api(path, options = {}) {
  const needsAuth = path.startsWith("/api/movie/") && path !== "/api/movie/status";
  let session = needsAuth ? await getValidAuthSession() : null;
  if (needsAuth && !session?.access_token) {
    throw new Error("ND AI ගිණුමට පිවිසෙන්න. ඉන්පසු ND ENGINE පිටුව නැවත විවෘත කරන්න.");
  }

  const send = async (accessToken) => {
    const headers = {};
    if (!(options.body instanceof FormData) && options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (accessToken) headers.Authorization = "Bearer " + accessToken;
    return fetch(ND_API + path, {
      method: options.method || "GET",
      headers,
      body: options.body instanceof FormData ? options.body : (options.body === undefined ? undefined : JSON.stringify(options.body)),
      signal: options.signal
    });
  };

  let response = await send(session?.access_token);
  if (needsAuth && response.status === 401) {
    session = await getValidAuthSession(true);
    if (session?.access_token) response = await send(session.access_token);
  }

  const type = response.headers.get("content-type") || "";
  if (!response.ok) {
    const data = type.includes("application/json") ? await response.json().catch(() => ({})) : { error: await response.text().catch(() => "") };
    throw new Error(data.error || data.message || ("සේවා දෝෂය: HTTP " + response.status));
  }
  if (type.includes("application/json")) return response.json();
  return response.blob();
}

function escapeText(value) {
  return String(value ?? "");
}

async function checkServices() {
  try {
    const data = await api("/api/movie/status");
    const session = await getValidAuthSession();
    state.signedIn = Boolean(session?.access_token);
    $("signInLink").hidden = state.signedIn;
    if (!state.signedIn) {
      state.servicesReady = false;
      $("serviceStatus").textContent = "ND AI ගිණුමට පිවිසෙන්න";
      $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#ffb36b";
      status($("planStatus"), "ND ENGINE භාවිත කිරීමට මුලින් ND AI ගිණුමට පිවිසෙන්න.", "error");
      updatePlanButton();
      return;
    }
    const movieAccount = await api("/api/movie/account-id");
    if (!movieAccount.enabled || !movieAccount.allowed) {
      state.servicesReady = false;
      $("serviceStatus").textContent = "ND ENGINE ආරක්ෂිතව අගුළු දමා ඇත";
      $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#ffb36b";
      const accountIdLine = movieAccount.user_id ? " ඔබගේ ND AI account ID: " + movieAccount.user_id + "." : "";
      status($("planStatus"), "ND ENGINE පිටුව deploy කළත් ගාස්තු ඇති generation දැනට අක්‍රීයයි. ගිණුමේ හිමිකරු / වැඩිහිටි භාරකරු පිරිවැය සහ අවසරය පරීක්ෂා කළ පසු Cloudflare nd-tools2 Worker එකේ ND_ENGINE_ENABLED=true සහ ND_ENGINE_ALLOWED_USER_IDS හි අනුමත account ID එක පමණක් සකස් කළ යුතුයි." + accountIdLine + " API keys කිසිවිටෙක chat එකට හෝ පොදු තැනකට දාන්න එපා.", "error");
      updatePlanButton();
      return;
    }
    if (!data.elevenlabs_configured) {
      state.servicesReady = false;
      $("serviceStatus").textContent = "ElevenLabs API key සකස් කර නැහැ";
      $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#ffb36b";
      status($("planStatus"), "Cloudflare nd-tools2 Worker එකේ ELEVENLABS_API_KEY secret එක සකස් කළ යුතුයි. API key එක Chat එකට එවන්න එපා.", "error");
      updatePlanButton();
      return;
    }
    const voiceData = await api("/api/movie/voices");
    state.voices = Array.isArray(voiceData.voices) ? voiceData.voices : [];
    state.servicesReady = state.voices.length > 0;
    if (!state.servicesReady) {
      $("serviceStatus").textContent = "ElevenLabs හඬ ලැයිස්තුව හිස්";
      $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#ffb36b";
      status($("planStatus"), "ElevenLabs ගිණුමේ භාවිත කළ හැකි හඬක් හමු වුණේ නැහැ.", "error");
      updatePlanButton();
      return;
    }
    $("serviceStatus").textContent = "ND AI සහ ElevenLabs සූදානම්";
    $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#71efc3";
    updatePlanButton();
  } catch (error) {
    state.servicesReady = false;
    $("serviceStatus").textContent = "සේවා සම්බන්ධතාව පරීක්ෂා කළ යුතුයි";
    $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#ff8585";
    status($("planStatus"), error.message, "error");
    updatePlanButton();
  }
}

function createVoiceSelect(character, index) {
  const label = document.createElement("label");
  label.textContent = "චරිතයේ හඬ";
  const select = document.createElement("select");
  select.dataset.characterId = character.id;
  const used = new Set([...state.voiceAssignments.entries()].map(([id, voice]) => id === character.id ? "" : voice));
  state.voices.forEach(voice => {
    const option = document.createElement("option");
    option.value = voice.voice_id;
    const category = voice.category ? " · " + voice.category : "";
    option.textContent = voice.name + category;
    select.appendChild(option);
  });
  const candidate = state.voices.find(v => !used.has(v.voice_id)) || state.voices[index % Math.max(1, state.voices.length)];
  if (candidate) {
    select.value = candidate.voice_id;
    state.voiceAssignments.set(character.id, candidate.voice_id);
  }
  select.addEventListener("change", () => {
    state.voiceAssignments.set(character.id, select.value);
    updateGenerateButton();
  });
  return { label, select };
}

function updateGenerateButton() {
  if (!state.plan) {
    $("generateMovieBtn").disabled = true;
    return;
  }
  const assigned = state.plan.characters.map(character => state.voiceAssignments.get(character.id)).filter(Boolean);
  const enoughDistinctVoices = state.voices.length >= state.plan.characters.length &&
    assigned.length === state.plan.characters.length &&
    new Set(assigned).size === state.plan.characters.length;
  $("generateMovieBtn").disabled = !enoughDistinctVoices || !$("paidConsent").checked || state.isGenerating;
  if (!enoughDistinctVoices) {
    status($("generationStatus"), "සෑම චරිතයකටම වෙනස් හඬක් තෝරන්න. ලබාගත හැකි හඬ ගණන: " + state.voices.length, "error");
  } else if ($("paidConsent").checked) {
    status($("generationStatus"), "සියලු චරිතවලට වෙන වෙනම හඬ තෝරා ඇත.", "good");
  } else {
    status($("generationStatus"), "චිත්‍රපටය ආරම්භ කිරීමට පෙර අවසරය තහවුරු කරන්න.");
  }
}

function renderPlan(plan) {
  state.plan = plan;
  state.characterImages.clear();
  state.voiceAssignments.clear();
  $("movieTitle").textContent = plan.movie_title;
  $("movieLogline").textContent = plan.logline || plan.visual_style || "";
  $("shotCount").textContent = plan.shots.length + " දර්ශන";
  const characterGrid = $("characterGrid");
  characterGrid.replaceChildren();

  plan.characters.forEach((character, index) => {
    const card = document.createElement("article");
    card.className = "character-card";
    const art = document.createElement("div");
    art.className = "character-art";
    art.textContent = "රූපය නිර්මාණය වීමට නියමිතයි";
    art.dataset.characterArt = character.id;
    const details = document.createElement("div");
    details.className = "character-details";
    const title = document.createElement("h4");
    title.textContent = character.name;
    const description = document.createElement("p");
    description.textContent = character.appearance;
    const voice = createVoiceSelect(character, index);
    const note = document.createElement("div");
    note.className = "voice-note";
    note.textContent = character.voice_description || "වෙන් කළ හඬ";
    details.append(title, description, voice.label, voice.select, note);
    card.append(art, details);
    characterGrid.appendChild(card);
  });

  const shotList = $("shotList");
  shotList.replaceChildren();
  const byId = new Map(plan.characters.map(c => [c.id, c]));
  plan.shots.forEach((shot, index) => {
    const card = document.createElement("article");
    card.className = "shot-card";
    const top = document.createElement("div");
    top.className = "shot-top";
    const title = document.createElement("strong");
    title.textContent = String(index + 1).padStart(2, "0") + " · " + shot.scene_title;
    const time = document.createElement("span");
    time.className = "shot-time";
    time.textContent = shot.seconds + " තත්පර";
    top.append(title, time);
    const action = document.createElement("p");
    action.className = "shot-description";
    action.textContent = shot.action || shot.visual_prompt;
    card.append(top, action);
    if (shot.speaker_id && shot.dialogue) {
      const speaker = byId.get(shot.speaker_id);
      const pill = document.createElement("span");
      pill.className = "speaker-pill";
      pill.textContent = "කතා කරන්නේ: " + (speaker?.name || shot.speaker_id);
      const dialogue = document.createElement("p");
      dialogue.className = "shot-dialogue";
      dialogue.textContent = "“" + shot.dialogue + "”";
      card.append(pill, dialogue);
    } else {
      const silent = document.createElement("span");
      silent.className = "speaker-pill";
      silent.textContent = "දෙබස් නැති දර්ශනය";
      card.append(silent);
    }
    shotList.appendChild(card);
  });

  const target = Number(plan.target_duration_seconds || 600);
  const allSeconds = plan.shots.reduce((sum, shot) => sum + Number(shot.seconds || 0), 0);
  const dialogueSeconds = plan.shots.filter(shot => shot.speaker_id && shot.dialogue).reduce((sum, shot) => sum + Number(shot.seconds || 0), 0);
  const rate = $("resolutionSelect").value === "720p" ? 0.07 : 0.05;
  const videoCost = target * rate;
  const lipsyncCost = dialogueSeconds / 60 * 3.3;
  $("costEstimate").textContent =
    "දර්ශන කාලය: " + allSeconds + " තත්පර. වීඩියෝ ඇස්තමේන්තුව: ඇ.ඩො. " + videoCost.toFixed(2) +
    " පමණ; Lip Sync: ඇ.ඩො. " + lipsyncCost.toFixed(2) +
    " පමණ. එකතුව: ඇ.ඩො. " + (videoCost + lipsyncCost).toFixed(2) +
    " පමණ. ND AI කතා සැලසුම් කිරීම, චරිත රූප සහ ElevenLabs හඬ ගාස්තු මෙයට ඇතුළත් නැහැ.";
  $("paidConsent").checked = false;
  updateGenerateButton();
  reveal("planPanel");
  $("planPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function currentTargetDuration() {
  return Number($("durationSelect").value);
}

function renderSmartBrief(brief) {
  const panel = $("smartBriefPanel");
  if (!brief) {
    panel.hidden = true;
    return;
  }
  $("smartBriefTitle").textContent = brief.movie_title || "AI Director විස්තරය";
  $("smartBriefPill").textContent = "Smart Prompt සූදානම්";
  const chips = $("smartBriefChips");
  chips.replaceChildren();
  [brief.genre, brief.tone, brief.setting, brief.visual_style, brief.sound_design].filter(Boolean).forEach(value => {
    chips.appendChild(h("span", "smart-chip", String(value)));
  });
  $("smartBriefLogline").textContent = brief.logline || "";
  const grid = $("smartBriefCharacters");
  grid.replaceChildren();
  (brief.characters || []).slice(0, 6).forEach(character => {
    const card = h("div", "smart-brief-card");
    card.appendChild(h("strong", "", character.name + (character.role ? " · " + character.role : "")));
    card.appendChild(h("p", "", character.personality || character.appearance || character.voice_description || ""));
    grid.appendChild(card);
  });
  const shots = $("smartBriefShots");
  shots.replaceChildren();
  (brief.shot_plan || []).slice(0, 12).forEach(shot => {
    const row = h("div", "smart-brief-shot");
    const title = h("b", "", shot.index + ". " + shot.scene_title + " · " + shot.seconds + "ත");
    row.appendChild(title);
    row.appendChild(document.createTextNode(" — " + [shot.action, shot.camera, shot.speaker && shot.dialogue ? shot.speaker + ": “" + shot.dialogue + "”" : ""].filter(Boolean).join(" · ")));
    shots.appendChild(row);
  });
  if (!(brief.shot_plan || []).length) {
    shots.appendChild(h("p", "small-note", "දර්ශන සැලැස්ම සකස් කිරීම කතාවේ කොටසක් ලෙසම සිදු කෙරේ."));
  }
  $("smartPromptText").value = brief.enhanced_prompt || "";
  panel.hidden = false;
}

function renderSmartQuestions(questions, disabled) {
  const list = $("smartDialogQuestions");
  list.replaceChildren();
  questions.forEach((question, qIndex) => {
    const box = h("div", "smart-question");
    box.appendChild(h("h4", "", question.label || "තෝරාගැනීම"));
    box.appendChild(h("p", "", question.question || ""));
    const row = h("div", "smart-choices");
    question.options.forEach((option, oIndex) => {
      const label = h("label", "smart-choice");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "smart-q-" + qIndex;
      input.value = option;
      input.dataset.questionIndex = String(qIndex);
      input.checked = question.answer ? option === question.answer : oIndex === 0;
      input.disabled = Boolean(disabled);
      const chip = h("span");
      chip.appendChild(document.createTextNode(option));
      if (option === question.answer) chip.appendChild(h("em", "ai-tag", "AI යෝජනාව"));
      label.append(input, chip);
      row.appendChild(label);
    });
    box.appendChild(row);
    list.appendChild(box);
  });
}

function setPopupDisabled(disabled) {
  const dialog = $("smartDetailsDialog");
  dialog.classList.toggle("disabled", disabled);
  $("smartAutoPick").disabled = disabled;
  $("smartExtraInstructions").disabled = disabled;
  $("smartDialogApply").disabled = disabled;
  $("smartDialogQuestions").querySelectorAll("input").forEach(input => { input.disabled = disabled; });
}

function collectPopupChoices() {
  const questions = state.brief?.missing_details || [];
  const auto = $("smartAutoPick").checked;
  const choices = questions.map((question, index) => {
    if (auto) return { label: question.label, answer: question.answer || question.options[0] };
    const picked = $("smartDialogQuestions").querySelector('input[name="smart-q-' + index + '"]:checked');
    return { label: question.label, answer: picked ? picked.value : (question.answer || question.options[0]) };
  }).filter(choice => choice.label && choice.answer);
  const extra = $("smartExtraInstructions").value.trim();
  if (extra) choices.push({ label: "අමතර උපදෙස්", answer: extra });
  return choices;
}

function openSmartDialog(brief) {
  const dialog = $("smartDetailsDialog");
  const questions = brief?.missing_details || [];
  const hasQuestions = questions.length > 0;
  $("smartDialogTitle").textContent = hasQuestions ? "ඔයාට වඩාත් ගැළපෙන විකල්ප තෝරන්න" : "අමතර උපදෙස් එකතු කරන්න";
  $("smartDialogQuestions").hidden = !hasQuestions;
  renderSmartQuestions(questions, false);
  $("smartAutoPick").checked = false;
  $("smartExtraInstructions").value = "";
  $("smartMovieConsent").checked = false;
  setPopupDisabled(false);
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  state.popupOpened = true;
}

function closeSmartDialog() {
  const dialog = $("smartDetailsDialog");
  if (typeof dialog.close === "function" && dialog.open) dialog.close();
  else dialog.removeAttribute("open");
}

function syncSmartDialogState() {
  const auto = $("smartAutoPick").checked;
  $("smartDialogQuestions").querySelectorAll("input").forEach(input => { input.disabled = auto; });
  $("smartDialogQuestions").classList.toggle("disabled", auto);
}

function buildCleanPrompt(extra) {
  const lines = [
    state.brief.enhanced_prompt,
    "Confirmed film settings: total length " + currentTargetDuration() + " seconds, aspect ratio " + $("aspectSelect").value + ", video quality " + $("resolutionSelect").value + ". Sinhala dialogue only.",
    "Every scene must be 5 to 15 seconds with at most one speaking character.",
    extra.length
      ? "User selected choices: " + extra.map(choice => choice.label + " = " + choice.answer).join("; ") + "."
      : "Use the AI Director recommendations exactly as written in this brief.",
    "Create the full storyboard now, following this brief exactly."
  ];
  return lines.join("\n").slice(0, 4950);
}

async function createStoryPlan(options = {}) {
  const silent = Boolean(options.silent);
  const usesBrief = Boolean(state.brief) && Boolean(state.briefChoices);
  const prompt = usesBrief
    ? buildCleanPrompt(state.briefChoices)
    : $("moviePrompt").value.trim();
  const session = await getValidAuthSession();
  if (!session?.access_token) {
    state.signedIn = false;
    $("signInLink").hidden = false;
    updatePlanButton();
    status($("planStatus"), "ND AI ගිණුමට පිවිසෙන්න.", "error");
    return;
  }
  if (!$("planConsent").checked) {
    status($("planStatus"), "කතාව සැලසුම් කිරීමට පෙර ගිණුමේ හිමිකරුගේ/දෙමාපියන්ගේ අවසරය තහවුරු කරන්න.", "error");
    return;
  }
  if (!prompt) {
    status($("planStatus"), "පළමුව චිත්‍රපට අදහස ලියන්න.", "error");
    return;
  }
  $("createPlanBtn").disabled = true;
  $("enhancePromptBtn").disabled = true;
  status($("planStatus"), silent
    ? "Smart Prompt එකෙන් කතාව, චරිත සහ දර්ශන සැලැස්ම සකස් කරමින්…"
    : "ND AI කතාව, චරිත සහ දර්ශන සැලැස්ම සකස් කරමින්…");
  hide("planPanel");
  try {
    const planResponse = await api("/api/movie/plan", {
      method: "POST",
      body: { prompt, duration_seconds: currentTargetDuration() }
    });
    renderPlan(planResponse.plan);
    status($("planStatus"), "කතාව සහ දර්ශන සැලැස්ම සූදානම්.", "good");
    return true;
  } catch (error) {
    status($("planStatus"), error.message, "error");
    return false;
  } finally {
    updatePlanButton();
  }
}

async function performSmartPromptFlow() {
  const basePrompt = $("moviePrompt").value.trim();
  if (!state.signedIn) {
    status($("planStatus"), "ND AI ගිණුමට පිවිසෙන්න.", "error");
    return;
  }
  if (!$("planConsent").checked) {
    status($("planStatus"), "Smart Prompt ආරම්භ කිරීමට පෙර අවසරය තහවුරු කරන්න.", "error");
    return;
  }
  if (!basePrompt) {
    status($("planStatus"), "පළමුව චිත්‍රපට අදහස ලියන්න.", "error");
    return;
  }
  state.enhancing = true;
  state.popupOpened = false;
  state.autoMovieArmed = false;
  state.briefChoices = null;
  updatePlanButton();
  status($("planStatus"), "AI Director ඔබේ අදහස විශ්ලේෂණය කර සම්පූර්ණ චිත්‍රපට විස්තරයක් සකස් කරමින්…");
  try {
    const response = await api("/api/movie/enhance-prompt", {
      method: "POST",
      body: {
        prompt: basePrompt,
        duration_seconds: currentTargetDuration(),
        aspect_ratio: $("aspectSelect").value,
        resolution: $("resolutionSelect").value
      }
    });
    state.brief = response.brief;
    renderSmartBrief(state.brief);
    status($("planStatus"), "AI Director විස්තරය සූදානම්. අඩුවෙන් තිබෙන තෝරාගැනීම් තහවුරු කරන්න.", "good");
    openSmartDialog(state.brief);
  } catch (error) {
    status($("planStatus"), error.message, "error");
  } finally {
    state.enhancing = false;
    updatePlanButton();
  }
}

async function applyPopupAndContinue(extraChoices, autoMovie) {
  if (!state.brief) return;
  const extra = Array.isArray(extraChoices) ? extraChoices.slice() : [];
  setPopupDisabled(true);
  closeSmartDialog();
  if (autoMovie) {
    state.autoMovieArmed = true;
  }
  status($("planStatus"), extra.length
    ? "ඔබ තෝරාගත් විකල්ප Smart Prompt එකට එකතු කරමින්…"
    : "AI යෝජනා පමණක් භාවිත කරමින් Smart Prompt එක සකසමින්…");
  try {
    if (extra.length) {
      const response = await api("/api/movie/enhance-prompt", {
        method: "POST",
        body: {
          prompt: $("moviePrompt").value.trim(),
          duration_seconds: currentTargetDuration(),
          aspect_ratio: $("aspectSelect").value,
          resolution: $("resolutionSelect").value,
          choices: extra
        }
      });
      state.brief = response.brief;
      renderSmartBrief(state.brief);
    }
    state.briefChoices = extra;
    const planned = await createStoryPlan({ silent: true });
    if (planned && state.autoMovieArmed) {
      state.autoMovieArmed = false;
      await autoContinueMovie();
    }
  } catch (error) {
    status($("planStatus"), error.message, "error");
    setPopupDisabled(false);
  }
}

async function autoContinueMovie() {
  if (!state.plan || state.autoMovieRunning || state.isGenerating) return;
  state.autoMovieRunning = true;
  try {
    $("paidConsent").checked = true;
    updateGenerateButton();
    if ($("generateMovieBtn").disabled) {
      status($("generationStatus"), "ස්වයංක්‍රීය චිත්‍රපට නිර්මාණය ආරම්භ කළ නොහැක: සියලු චරිතවලට වෙනස් හඬ ලබා ගත හැකිදැයි පරීක්ෂා කරන්න.", "error");
      return;
    }
    await generateMovie();
  } finally {
    state.autoMovieRunning = false;
    updateGenerateButton();
  }
}

function selectedCharacterIds(shot) {
  const valid = new Set(state.plan.characters.map(c => c.id));
  const ids = Array.isArray(shot.character_ids) ? shot.character_ids.filter(id => valid.has(id)) : [];
  if (shot.speaker_id && valid.has(shot.speaker_id) && !ids.includes(shot.speaker_id)) ids.unshift(shot.speaker_id);
  return ids;
}

async function generateCharacterReferenceImages() {
  let index = 0;
  for (const character of state.plan.characters) {
    index++;
    logProgress("චරිත රූපය නිර්මාණය කරමින්: " + character.name);
    const prompt = [
      "Create a single original high-quality cinematic 3D animated feature-film character reference portrait.",
      "Character name: " + character.name + ".",
      "Exact stable appearance: " + character.appearance,
      "Character design guidance: " + character.reference_prompt,
      "Full head and upper body visible, centered, clear face, neutral pose, neutral studio background, detailed consistent costume, no text, no watermark, no other characters.",
      "This image is the permanent visual identity reference for this character. Do not include any other person."
    ].join(" ");
    const response = await api("/api/movie/character-image", { method: "POST", body: { prompt: prompt.slice(0, 1150) } });
    if (!response.image || !String(response.image).startsWith("data:image/")) {
      throw new Error(character.name + " සඳහා චරිත රූපය නිර්මාණය කළ නොහැකි විය.");
    }
    state.characterImages.set(character.id, response.image);
    const art = document.querySelector('[data-character-art="' + CSS.escape(character.id) + '"]');
    if (art) {
      const img = document.createElement("img");
      img.src = response.image;
      img.alt = character.name;
      art.replaceChildren(img);
    }
    setProgress(5 + index / state.plan.characters.length * 10, character.name + " චරිත රූපය සූදානම්");
    logProgress(character.name + " චරිත රූපය සූදානම්.", "done");
  }
}

async function generateVoiceForShot(shot) {
  const voiceId = state.voiceAssignments.get(shot.speaker_id);
  if (!voiceId) {
    const character = state.plan.characters.find(c => c.id === shot.speaker_id);
    throw new Error((character?.name || "චරිතය") + " සඳහා හඬක් තෝරා නැහැ.");
  }
  const audioBlob = await api("/api/movie/tts", {
    method: "POST",
    body: { voice_id: voiceId, text: shot.dialogue, emotion: shot.emotion || "neutral" }
  });
  if (!(audioBlob instanceof Blob) || !audioBlob.size) throw new Error("සිංහල දෙබස් හඬ නිර්මාණය අසාර්ථකයි.");
  return new File([audioBlob], shot.id + ".mp3", { type: audioBlob.type || "audio/mpeg" });
}

async function createVideoShot(shot, index) {
  const characters = state.plan.characters;
  const ids = selectedCharacterIds(shot);
  const visible = ids.map(id => characters.find(c => c.id === id)).filter(Boolean);
  const references = visible.map(c => state.characterImages.get(c.id)).filter(Boolean).slice(0, 10);
  const speaker = shot.speaker_id ? characters.find(c => c.id === shot.speaker_id) : null;
  const visualPrompt = [
    state.plan.visual_style,
    shot.visual_prompt,
    "Scene action: " + shot.action,
    "Camera: " + shot.camera,
    "Use these character identity references exactly; preserve face, hair, costume, proportions, age and colors. Do not redesign characters.",
    ...visible.map((c, index) => "Reference image <IMAGE_" + index + "> belongs ONLY to character " + c.name + ". Visual identity: " + c.appearance + ". Never swap this identity with another character."),
    shot.dialogue && speaker
      ? "Dialogue shot: " + speaker.name + " is the ONLY character speaking on screen. Show this character alone or clearly front-facing and well-lit, with the entire mouth visible. No cuts during this dialogue. All other visible characters remain silent, their mouths closed. Do not generate subtitles or written text."
      : "No spoken dialogue in this shot. Characters do not speak. Use cinematic actions, environment ambience and sound effects only.",
    "High-quality original 3D animated feature film, smooth natural motion, consistent character design, cinematic lighting, stable anatomy, no logos, no watermark."
  ].filter(Boolean).join("\n");

  const clip = await api("/api/movie/clip", {
    method: "POST",
    body: {
      prompt: visualPrompt.slice(0, 2350),
      seconds: shot.seconds,
      aspect_ratio: $("aspectSelect").value,
      resolution: $("resolutionSelect").value,
      reference_images: references
    }
  });
  if (!clip.video_url) throw new Error("දර්ශනය " + (index + 1) + " වීඩියෝවක් ලබා දුන්නේ නැහැ.");
  return clip.video_url;
}

async function makeLipSyncedVideo(videoUrl, audioFile, shot) {
  const form = new FormData();
  form.append("video_url", videoUrl);
  form.append("audio_file", audioFile, audioFile.name);
  const job = await api("/api/movie/lipsync", { method: "POST", body: form });
  if (!job.lipsync_id) throw new Error("Lip Sync job එක ආරම්භ කළ නොහැකි විය.");
  logProgress("Lip Sync ආරම්භයි: " + shot.scene_title);
  for (let attempt = 0; attempt < 90; attempt++) {
    await sleep(10000);
    const result = await api("/api/movie/lipsync/" + encodeURIComponent(job.lipsync_id));
    if (result.status === "completed" && result.synced_video_url) return result.synced_video_url;
    if (result.status === "failed" || result.status === "rejected") {
      throw new Error("Lip Sync අසාර්ථකයි (" + result.status + "): " + (result.error || "මෙම දර්ශනය සකස් කළ නොහැකි විය."));
    }
    $("progressLabel").textContent = "Lip Sync සකස් වෙමින්… " + result.status;
  }
  throw new Error("Lip Sync එකට වැඩි කාලයක් ගත වුණා. නැවත උත්සාහ කරන්න.");
}

async function downloadRemoteVideo(url) {
  const proxy = ND_API + "/api/movie/media?url=" + encodeURIComponent(url);
  const response = await fetch(proxy);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "වීඩියෝ දර්ශනය බාගත කළ නොහැකි විය.");
  }
  return response.blob();
}

async function getFFmpeg() {
  if (state.ffmpeg) return state.ffmpeg;
  $("progressLabel").textContent = "චිත්‍රපට සංස්කරණ යන්ත්‍රය සූදානම් කරමින්…";
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
    import("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js"),
    import("https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js")
  ]);
  const ffmpeg = new FFmpeg();
  ffmpeg.on("log", ({ message }) => {
    if (message && /error|failed/i.test(message)) $("progressLabel").textContent = message.slice(0, 120);
  });
  ffmpeg.on("progress", ({ progress }) => {
    if (Number.isFinite(progress)) $("progressLabel").textContent = "වීඩියෝ එකතු කරමින්… " + Math.round(progress * 100) + "%";
  });
  const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";
  await ffmpeg.load({
    coreURL: await toBlobURL(base + "/ffmpeg-core.js", "text/javascript"),
    wasmURL: await toBlobURL(base + "/ffmpeg-core.wasm", "application/wasm")
  });
  state.ffmpeg = ffmpeg;
  return ffmpeg;
}

async function writeBlob(ffmpeg, name, blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  await ffmpeg.writeFile(name, bytes);
}

async function assembleMovie(clipItems) {
  const ffmpeg = await getFFmpeg();
  const concatLines = [];
  for (let i = 0; i < clipItems.length; i++) {
    const item = clipItems[i];
    const n = String(i + 1).padStart(3, "0");
    setProgress(78 + ((i + 1) / clipItems.length) * 16, "දර්ශනය " + (i + 1) + "/" + clipItems.length + " එකතු කරමින්…");
    logProgress("වීඩියෝ දර්ශනය බාගත කරමින්: " + (i + 1) + "/" + clipItems.length);
    const syncedBlob = await downloadRemoteVideo(item.finalUrl);
    const syncedName = "synced-" + n + ".mp4";
    await writeBlob(ffmpeg, syncedName, syncedBlob);
    let finalName = syncedName;

    if (item.originalUrl && item.hasDialogue) {
      try {
        const originalBlob = await downloadRemoteVideo(item.originalUrl);
        const originalName = "original-" + n + ".mp4";
        await writeBlob(ffmpeg, originalName, originalBlob);
        const mixedName = "mixed-" + n + ".mp4";
        const mix = await ffmpeg.exec([
          "-i", syncedName,
          "-i", originalName,
          "-filter_complex", "[0:a]volume=1.0[voice];[1:a]volume=0.22[amb];[voice][amb]amix=inputs=2:duration=first:dropout_transition=1[a]",
          "-map", "0:v:0", "-map", "[a]",
          "-c:v", "copy", "-c:a", "aac", "-b:a", "128k",
          "-shortest", mixedName
        ]);
        if (mix === 0) finalName = mixedName;
        else logProgress("දර්ශනය " + (i + 1) + ": පසුබිම් හඬ මිශ්‍ර කළ නොහැකි විය; දෙබස් හඬ භාවිත කරයි.");
      } catch (error) {
        logProgress("දර්ශනය " + (i + 1) + ": පසුබිම් ශබ්දය එක් කිරීමට නොහැකි විය.");
      }
    }
    concatLines.push("file '" + finalName + "'");
    if (item.originalUrl) {
      try { await ffmpeg.deleteFile("original-" + n + ".mp4"); } catch (_) {}
    }
    if (finalName !== syncedName) {
      try { await ffmpeg.deleteFile(syncedName); } catch (_) {}
    }
  }
  await ffmpeg.writeFile("concat-list.txt", new TextEncoder().encode(concatLines.join("\n")));
  $("progressLabel").textContent = "අවසාන MP4 ගොනුව සකස් කරමින්…";
  let exit = await ffmpeg.exec(["-f", "concat", "-safe", "0", "-i", "concat-list.txt", "-c", "copy", "-movflags", "+faststart", "nd-engine-final.mp4"]);
  if (exit !== 0) {
    logProgress("දර්ශන එකතු කිරීමේදී codec වෙනසක් හමු වුණා. නැවත encode කරමින්…");
    exit = await ffmpeg.exec([
      "-f", "concat", "-safe", "0", "-i", "concat-list.txt",
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "25",
      "-c:a", "aac", "-b:a", "128k", "-pix_fmt", "yuv420p",
      "-movflags", "+faststart", "nd-engine-final.mp4"
    ]);
  }
  if (exit !== 0) throw new Error("සියලු දර්ශන එකම MP4 වීඩියෝවකට එක් කළ නොහැකි විය.");
  const output = await ffmpeg.readFile("nd-engine-final.mp4");
  return new Blob([output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength)], { type: "video/mp4" });
}

async function generateMovie() {
  if (state.isGenerating || !state.plan) return;
  if (!$("paidConsent").checked) {
    status($("generationStatus"), "ඉදිරියට යාමට පෙර ගෙවීම් සහ ගිණුම් හිමිකරුගේ අවසරය තහවුරු කරන්න.", "error");
    return;
  }
  for (const character of state.plan.characters) {
    if (!state.voiceAssignments.get(character.id)) {
      status($("generationStatus"), character.name + " සඳහා හඬක් තෝරන්න.", "error");
      return;
    }
  }
  state.isGenerating = true;
  $("generateMovieBtn").disabled = true;
  $("createPlanBtn").disabled = true;
  reveal("progressPanel");
  $("progressLog").replaceChildren();
  setProgress(0, "නිර්මාණය ආරම්භ කරමින්…");
  const outputItems = [];
  try {
    await generateCharacterReferenceImages();
    logProgress("සියලු චරිත සඳහා visual reference images සූදානම්.", "done");
    const total = state.plan.shots.length;
    for (let i = 0; i < total; i++) {
      const shot = state.plan.shots[i];
      const start = 15 + (i / total) * 58;
      setProgress(start, "දර්ශනය " + (i + 1) + "/" + total + " නිර්මාණය කරමින්…");
      logProgress("දර්ශනය " + (i + 1) + "/" + total + ": " + shot.scene_title);
      const originalUrl = await createVideoShot(shot, i);
      let finalUrl = originalUrl;
      if (shot.speaker_id && shot.dialogue) {
        logProgress("සිංහල දෙබස් හඬ නිර්මාණය කරමින්: " + shot.scene_title);
        const audioFile = await generateVoiceForShot(shot);
        finalUrl = await makeLipSyncedVideo(originalUrl, audioFile, shot);
        logProgress("Lip Sync සාර්ථකයි: " + shot.scene_title, "done");
      }
      outputItems.push({
        originalUrl,
        finalUrl,
        hasDialogue: Boolean(shot.speaker_id && shot.dialogue)
      });
      setProgress(15 + ((i + 1) / total) * 63, "දර්ශනය " + (i + 1) + "/" + total + " සම්පූර්ණයි");
      logProgress("දර්ශනය " + (i + 1) + " සම්පූර්ණයි.", "done");
    }
    const finalBlob = await assembleMovie(outputItems);
    if (state.finalUrl) URL.revokeObjectURL(state.finalUrl);
    state.finalUrl = URL.createObjectURL(finalBlob);
    $("finalVideo").src = state.finalUrl;
    $("downloadFinal").href = state.finalUrl;
    $("downloadFinal").download = (state.plan.movie_title || "ND-ENGINE-Movie").replace(/[^\w\-]+/g, "-") + ".mp4";
    setProgress(100, "චිත්‍රපටය සූදානම්!");
    reveal("outputPanel");
    $("outputPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    logProgress("සම්පූර්ණ චිත්‍රපටය MP4 ලෙස සකස් කළා.", "done");
    status($("generationStatus"), "චිත්‍රපටය සාර්ථකව නිර්මාණය කළා.", "good");
  } catch (error) {
    console.error("ND ENGINE movie generation failed:", error);
    logProgress(error.message, "error");
    status($("generationStatus"), error.message + " සාර්ථකව නිර්මාණය කළ දර්ශන නැවත භාවිත නොකරන අතර, මෙම උත්සාහය නතර කළා.", "error");
    $("progressLabel").textContent = "නිර්මාණය නතර විය";
  } finally {
    state.isGenerating = false;
    $("generateMovieBtn").disabled = false;
    updatePlanButton();
  }
}

function resetStudio() {
  if (state.finalUrl) URL.revokeObjectURL(state.finalUrl);
  state.finalUrl = null;
  state.plan = null;
  state.brief = null;
  state.briefChoices = null;
  state.autoMovieArmed = false;
  state.autoMovieRunning = false;
  state.characterImages.clear();
  state.voiceAssignments.clear();
  hide("planPanel");
  hide("progressPanel");
  hide("outputPanel");
  hide("smartBriefPanel");
  $("finalVideo").removeAttribute("src");
  $("downloadFinal").removeAttribute("href");
  $("moviePrompt").focus();
  updatePlanButton();
  status($("planStatus"), "අලුත් චිත්‍රපට අදහසක් ලබාදෙන්න.");
}

function bindEvents() {
  $("planConsent").addEventListener("change", updatePlanButton);
  $("createPlanBtn").addEventListener("click", () => {
    if (state.brief && Array.isArray(state.briefChoices)) {
      createStoryPlan({ silent: true });
    } else {
      createStoryPlan();
    }
  });
  $("enhancePromptBtn").addEventListener("click", performSmartPromptFlow);
  $("generateMovieBtn").addEventListener("click", generateMovie);
  $("paidConsent").addEventListener("change", updateGenerateButton);
  $("newMovieBtn").addEventListener("click", resetStudio);
  $("resolutionSelect").addEventListener("change", () => {
    if (state.plan) renderPlan(state.plan);
  });
  $("buildPlanFromBriefBtn").addEventListener("click", () => {
    if (!state.brief) return;
    const promptNode = $("smartPromptText");
    const edited = promptNode && promptNode.value.trim();
    if (edited) state.brief = { ...state.brief, enhanced_prompt: edited };
    state.briefChoices = state.briefChoices || [];
    createStoryPlan({ silent: true });
  });
  $("editSmartBriefBtn").addEventListener("click", () => {
    if (!state.brief) return;
    openSmartDialog(state.brief);
  });
  $("smartAutoPick").addEventListener("change", syncSmartDialogState);
  $("smartDialogClose").addEventListener("click", () => { state.autoMovieArmed = false; closeSmartDialog(); });
  $("smartDialogCancel").addEventListener("click", () => { state.autoMovieArmed = false; closeSmartDialog(); });
  $("smartDetailsDialog").addEventListener("cancel", (event) => {
    state.autoMovieArmed = false;
    if (state.enhancing) event.preventDefault();
  });
  $("smartDialogForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const choices = collectPopupChoices();
    const autoMovie = $("smartMovieConsent").checked;
    applyPopupAndContinue(choices, autoMovie);
  });
}

bindEvents();
checkServices();
