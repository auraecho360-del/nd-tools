const ND_API = "https://nd-tools2.auraecho360.workers.dev";
const $ = (id) => document.getElementById(id);
const state = {
  plan: null,
  voices: [],
  characterImages: new Map(),
  voiceAssignments: new Map(),
  ffmpeg: null,
  finalUrl: null,
  isGenerating: false,
  signedIn: false,
  servicesReady: false,
  engineReady: false,
  engineActors: [],
  pendingEngineRender: null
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
  const button = $("createPlanBtn");
  if (!button) return;
  button.disabled = !state.signedIn || !state.servicesReady || !$("planConsent").checked || state.isGenerating;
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
    const preview = document.createElement("button");
    preview.type = "button";
    preview.className = "secondary-button";
    preview.textContent = "පවතින 3D Engine එකේ පෙරදසුන් කරන්න";
    preview.addEventListener("click", () => previewShotInExistingEngine(shot));
    card.appendChild(preview);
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

async function createStoryPlan() {
  const prompt = $("moviePrompt").value.trim();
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
  status($("planStatus"), "ND AI කතාව, චරිත සහ දර්ශන සැලැස්ම සකස් කරමින්…");
  hide("planPanel");
  try {
    const planResponse = await api("/api/movie/plan", {
      method: "POST",
      body: { prompt, duration_seconds: Number($("durationSelect").value) }
    });
    renderPlan(planResponse.plan);
    status($("planStatus"), "කතාව සහ දර්ශන සැලැස්ම සූදානම්.", "good");
  } catch (error) {
    status($("planStatus"), error.message, "error");
  } finally {
    updatePlanButton();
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

function buildEngineShotCommand(shot, audioBlob = null) {
  const performance = shot.performance || {};
  const cameraDirection = shot.camera_direction || {};
  const atmosphere = shot.atmosphere || {};
  const ids = selectedCharacterIds(shot);
  const stageActors = Array.isArray(shot.stage_blocking?.actors) && shot.stage_blocking.actors.length
    ? shot.stage_blocking.actors
    : ids.map((character_id, index) => ({
        character_id,
        screen_position: { x: (index - (ids.length - 1) / 2) * 0.65, depth: 0 },
        facing_target: shot.speaker_id === character_id ? "toward camera" : "toward scene partner",
        gaze_target: shot.speaker_id === character_id ? "camera" : "speaking character",
        body_pose: shot.speaker_id === character_id ? "speaking naturally" : "listening attentively",
        relationship_to_other_actors: "Maintain cinematic eyeline continuity."
      }));
  const actorPerformances = Array.isArray(shot.actor_performances) && shot.actor_performances.length
    ? shot.actor_performances
    : ids.map((character_id) => ({
        character_id,
        primary_action: character_id === shot.speaker_id
          ? (performance.primary_action || shot.action || "Speak naturally")
          : "Listen and react silently to the speaking character",
        body_language: character_id === shot.speaker_id
          ? (performance.body_language || "")
          : "Attentive listening posture",
        facial_acting: character_id === shot.speaker_id
          ? (performance.facial_acting || shot.emotion || "neutral")
          : "Subtle attentive expression",
        gaze_target: character_id === shot.speaker_id ? "scene partner or camera" : "speaking character",
        action_beats: character_id === shot.speaker_id
          ? (performance.action_beats || [])
          : []
      }));
  const description = [
    shot.action, performance.primary_action, performance.facial_acting,
    ...(performance.action_beats || []).flatMap((beat) => [beat.action, beat.body_pose, beat.gesture])
  ].filter(Boolean).join(" ").toLowerCase();
  let expression = ["neutral", "happy", "sad", "angry", "surprised"].includes(shot.engine_expression)
    ? shot.engine_expression : "neutral";
  if (/happy|joy|smile|සතුට|හිනා/.test(description)) expression = "happy";
  else if (/sad|sorrow|දුක/.test(description)) expression = "sad";
  else if (/angry|rage|furious|කෝප/.test(description)) expression = "angry";
  else if (/surpris|shock|astonish|පුදුම/.test(description)) expression = "surprised";
  return {
    duration_seconds: shot.seconds,
    motion: shot.engine_motion || "custom",
    expression,
    environment: /sunset|dawn|golden hour/i.test((atmosphere.lighting || "") + " " + (atmosphere.environment || ""))
      ? "sunset" : /studio|interior|bright/i.test((atmosphere.lighting || "") + " " + (atmosphere.environment || ""))
        ? "studio" : "night",
    dialogue: shot.dialogue || "",
    speaker_id: shot.speaker_id || null,
    performance: {
      primary_action: performance.primary_action || shot.action || "",
      preparation: performance.preparation || "",
      action_beats: Array.isArray(performance.action_beats) ? performance.action_beats.slice(0, 5) : [],
      body_language: performance.body_language || "",
      facial_acting: performance.facial_acting || "",
      gaze_target: performance.gaze_target || "",
      movement_path: performance.movement_path || {},
      interaction: performance.interaction || "",
      recovery: performance.recovery || ""
    },
    stage_blocking: { actors: stageActors },
    actor_performances: actorPerformances,
    cinematic: shot.cinematic || {},
    camera_direction: {
      shot_size: cameraDirection.shot_size || "medium shot",
      angle: cameraDirection.angle || "eye level",
      movement: cameraDirection.movement || shot.camera || "",
      focus_target: cameraDirection.focus_target || "",
      transition: cameraDirection.transition || "cut"
    },
    atmosphere: {
      lighting: atmosphere.lighting || "",
      environment: atmosphere.environment || "",
      visual_effects: Array.isArray(atmosphere.visual_effects) ? atmosphere.visual_effects : [],
      sound_cues: Array.isArray(atmosphere.sound_cues) ? atmosphere.sound_cues : []
    },
    audio_blob: audioBlob
  };
}

async function waitForEngineReady() {
  const frame = $("engineStageFrame");
  if (!frame?.contentWindow) throw new Error("ND ENGINE 3D stage is not available.");
  if (state.engineReady) return;
  try {
    const snapshot = frame.contentWindow.ndEngineStatus?.();
    if (snapshot?.ready) {
      state.engineReady = true;
      state.engineActors = Array.isArray(snapshot.actors) ? snapshot.actors : [];
      return;
    }
  } catch (error) {
    console.warn("ND ENGINE same-origin readiness probe failed:", error);
  }
  await new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error("ND ENGINE 3D stage did not become ready. Reload the movie studio."));
    }, 25000);
    const onMessage = (event) => {
      if (event.origin !== location.origin || event.source !== frame.contentWindow || event.data?.type !== "nd-engine:ready") return;
      clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      state.engineReady = true;
      resolve();
    };
    window.addEventListener("message", onMessage);
  });
}

function renderWithExistingEngine(commands) {
  const frame = $("engineStageFrame");
  return new Promise((resolve, reject) => {
    const totalSeconds = commands.reduce((sum, shot) => sum + (Number(shot.duration_seconds) || 5), 0);
    const timeout = window.setTimeout(() => {
      state.pendingEngineRender = null;
      reject(new Error("ND ENGINE render timed out. The local browser may not have enough memory for this movie."));
    }, totalSeconds * 1000 + 180000);
    state.pendingEngineRender = {
      resolve: (blob) => {
        clearTimeout(timeout);
        state.pendingEngineRender = null;
        resolve(blob);
      },
      reject: (error) => {
        clearTimeout(timeout);
        state.pendingEngineRender = null;
        reject(error);
      }
    };
    frame.contentWindow.postMessage({
      type: "nd-engine:render-timeline",
      shots: commands
    }, location.origin);
  });
}

async function convertEngineCaptureToMp4(webmBlob) {
  if (!(webmBlob instanceof Blob) || !webmBlob.size) throw new Error("ND ENGINE did not return a recorded movie.");
  const ffmpeg = await getFFmpeg();
  await writeBlob(ffmpeg, "nd-engine-capture.webm", webmBlob);
  $("progressLabel").textContent = "ND ENGINE recording එක MP4 බවට පරිවර්තනය කරමින්…";
  const exit = await ffmpeg.exec([
    "-i", "nd-engine-capture.webm",
    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-threads", "2",
    "-c:a", "aac", "-b:a", "96k", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", "nd-engine-final.mp4"
  ]);
  if (exit !== 0) throw new Error("ND ENGINE recording එක MP4 බවට පරිවර්තනය කළ නොහැකි විය.");
  const output = await ffmpeg.readFile("nd-engine-final.mp4");
  try { await ffmpeg.deleteFile("nd-engine-capture.webm"); } catch (_) {}
  return new Blob([output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength)], { type: "video/mp4" });
}

async function generateMovie() {
  if (state.isGenerating || !state.plan) return;
  if (!$("paidConsent").checked) {
    status($("generationStatus"), "ඉදිරියට යාමට පෙර ගිණුම් හිමිකරුගේ/දෙමාපියන්ගේ අවසරය තහවුරු කරන්න.", "error");
    return;
  }
  for (const character of state.plan.characters) {
    if (!state.voiceAssignments.get(character.id)) {
      status($("generationStatus"), character.name + " සඳහා වෙනම හඬක් තෝරන්න.", "error");
      return;
    }
  }
  state.isGenerating = true;
  $("generateMovieBtn").disabled = true;
  $("createPlanBtn").disabled = true;
  reveal("progressPanel");
  $("progressLog").replaceChildren();
  setProgress(0, "පවතින ND ENGINE එක සූදානම් කරමින්…");
  try {
    const frame = $("engineStageFrame");
    if (!frame?.contentWindow) throw new Error("ND ENGINE 3D stage එක විවෘත නැහැ.");
    frame.contentWindow.postMessage({ type: "nd-engine:audio-unlock" }, location.origin);
    await waitForEngineReady();
    const loaded = Array.isArray(state.engineActors) ? state.engineActors : [];
    const primary = loaded.find((actor) => actor.primary);
    const extras = loaded.filter((actor) => !actor.primary);
    const extrasById = new Map(extras.map((actor) => [actor.id, actor]));
    const missing = state.plan.characters.slice(1).filter((character) => !extrasById.has(character.id));
    const unrigged = [];
    if (primary && Number(primary.bones) < 1) unrigged.push("char-1.glb (rig skeleton missing)");
    for (const character of state.plan.characters.slice(1)) {
      const actor = extrasById.get(character.id);
      if (actor && Number(actor.bones) < 1) unrigged.push(character.id + ".glb (rig skeleton missing)");
    }
    if (!primary || primary.id !== "char-1" || missing.length || unrigged.length) {
      const needed = missing.map((character) => character.id + ".glb");
      const problems = [...needed, ...unrigged];
      throw new Error("True 3D render එකට rigged GLB character models අවශ්‍යයි. Lead එක char-1.glb විය යුතුයි. Load/replace කරන්න: " + (problems.length ? problems.join(", ") : "char-1.glb") + ".");
    }
    const noClipActors = loaded.filter((actor) => actor.primary || state.plan.characters.some((character) => character.id === actor.id))
      .filter((actor) => Number(actor.clips) < 1);
    noClipActors.forEach((actor) => logProgress(actor.id + ": embedded animation clips නැහැ; available procedural fallback motion භාවිතා වේ."));

    await generateCharacterReferenceImages();
    logProgress("චරිත සඳහා visual reference images සූදානම්. ඒවා rigged 3D model වෙනුවට භාවිත නොකරයි.", "done");

    const audioByShot = new Map();
    const spokenShots = state.plan.shots.filter((shot) => shot.speaker_id && shot.dialogue);
    for (let index = 0; index < spokenShots.length; index += 1) {
      const shot = spokenShots[index];
      setProgress(12 + ((index + 1) / Math.max(1, spokenShots.length)) * 20, "සිංහල character voice " + (index + 1) + "/" + spokenShots.length + " සකස් කරමින්…");
      logProgress("වෙනම character voice: " + shot.scene_title);
      audioByShot.set(shot.id, await generateVoiceForShot(shot));
    }

    const commands = state.plan.shots.map((shot) => buildEngineShotCommand(shot, audioByShot.get(shot.id) || null));
    logProgress("සියලුම shots එකම ND ENGINE 3D stage එකට අනුපිළිවෙළින් යොමු කරමින්…", "done");
    setProgress(35, "පවතින Three.js Engine එකෙන් සජීවී චිත්‍රපටය render කරමින්…");
    const webmBlob = await renderWithExistingEngine(commands);
    logProgress("ND ENGINE එකේ සම්පූර්ණ scene timeline recording එක ලැබුණා.", "done");
    setProgress(82, "අවසාන MP4 ගොනුව සකස් කරමින්…");
    const finalBlob = await convertEngineCaptureToMp4(webmBlob);
    if (state.finalUrl) URL.revokeObjectURL(state.finalUrl);
    state.finalUrl = URL.createObjectURL(finalBlob);
    $("finalVideo").src = state.finalUrl;
    $("downloadFinal").href = state.finalUrl;
    $("downloadFinal").download = (state.plan.movie_title || "ND-ENGINE-Movie").replace(/[^\w\-]+/g, "-") + ".mp4";
    setProgress(100, "චිත්‍රපටය සූදානම්!");
    reveal("outputPanel");
    $("outputPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    logProgress("පවතින ND ENGINE animation code එකෙන් MP4 render කළා.", "done");
    status($("generationStatus"), "ND ENGINE චිත්‍රපටය සාර්ථකව සකස් කළා.", "good");
  } catch (error) {
    console.error("ND ENGINE movie generation failed:", error);
    if (state.pendingEngineRender) state.pendingEngineRender.reject(error);
    logProgress(error.message, "error");
    status($("generationStatus"), error.message, "error");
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
  state.characterImages.clear();
  state.voiceAssignments.clear();
  hide("planPanel");
  hide("progressPanel");
  hide("outputPanel");
  $("finalVideo").removeAttribute("src");
  $("downloadFinal").removeAttribute("href");
  $("moviePrompt").focus();
  status($("planStatus"), "අලුත් චිත්‍රපට අදහසක් ලබාදෙන්න.");
}

function previewShotInExistingEngine(shot) {
  const frame = $("engineStageFrame");
  if (!frame?.contentWindow) {
    status($("planStatus"), "ND ENGINE 3D runtime එක තවම සූදානම් නැහැ.", "error");
    return;
  }
  const performance = shot.performance || {};
  const description = [
    shot.action, shot.visual_prompt, shot.camera, shot.emotion,
    performance.primary_action, performance.preparation, performance.body_language,
    performance.facial_acting, performance.gaze_target, performance.interaction,
    performance.recovery, ...(performance.action_beats || []).flatMap(beat => [beat.action, beat.body_pose, beat.gesture])
  ].filter(Boolean).join(" ").toLowerCase();
  const motionHints = ["idle", "walk", "wave", "dance", "run", "jump", "attack", "fly", "cast", "hit"];
  let motion = motionHints.includes(shot.engine_motion) ? shot.engine_motion : "idle";
  if (!shot.engine_motion) {
    if (/fly|soar|පියාඹ|පියාසර/.test(description)) motion = "fly";
    else if (/jump|leap|පනි|පැන/.test(description)) motion = "jump";
    else if (/attack|strike|fight|සටන්|පහර/.test(description)) motion = "attack";
    else if (/run|chase|දුව/.test(description)) motion = "run";
    else if (/walk|move|travel|approach|ගමන්/.test(description)) motion = "walk";
    else if (/cast|magic|energy|spell|ශක්ති|මන්ත්‍ර/.test(description)) motion = "cast";
    else if (/hit|impact|stumble|පහර වැදී/.test(description)) motion = "hit";
    else if (/wave|greet|hello|hand|අත වන|ආචාර/.test(description)) motion = "wave";
    else if (/dance|celebrat|නට|සතුට/.test(description)) motion = "dance";
  }
  let expression = ["neutral", "happy", "sad", "angry", "surprised"].includes(shot.engine_expression) ? shot.engine_expression : "neutral";
  if (/happy|joy|smile|සතුට|හිනා/.test(description)) expression = "happy";
  else if (/sad|cry|sorrow|දුක/.test(description)) expression = "sad";
  else if (/angry|rage|furious|කෝප/.test(description)) expression = "angry";
  else if (/surpris|shock|astonish|පුදුම/.test(description)) expression = "surprised";
  const cameraDirection = shot.camera_direction || {};
  const atmosphere = shot.atmosphere || {};
  frame.contentWindow.postMessage({
    type: "nd-engine:apply",
    requestId: String(shot.id || shot.scene_title || Date.now()),
    command: {
      motion, expression,
      speaker_id: shot.speaker_id || null,
      cinematic: shot.cinematic || {},
      environment: /sunset|dawn|golden hour/i.test(atmosphere.lighting + " " + atmosphere.environment) ? "sunset" : /studio|interior|bright/i.test(atmosphere.lighting + " " + atmosphere.environment) ? "studio" : "night",
      dialogue: shot.dialogue || "",
      performance: {
        primary_action: performance.primary_action || shot.action || "",
        preparation: performance.preparation || "",
        action_beats: Array.isArray(performance.action_beats) ? performance.action_beats.slice(0, 5) : [],
        body_language: performance.body_language || "",
        facial_acting: performance.facial_acting || "",
        gaze_target: performance.gaze_target || "",
        movement_path: performance.movement_path || {},
        interaction: performance.interaction || "",
        recovery: performance.recovery || ""
      },
      stage_blocking: {
        actors: Array.isArray(shot.stage_blocking?.actors) ? shot.stage_blocking.actors : []
      },
      actor_performances: Array.isArray(shot.actor_performances) ? shot.actor_performances : [],
      camera_direction: {
        shot_size: cameraDirection.shot_size || "medium shot",
        angle: cameraDirection.angle || "eye level",
        movement: cameraDirection.movement || shot.camera || "",
        focus_target: cameraDirection.focus_target || "",
        transition: cameraDirection.transition || "cut"
      },
      atmosphere: {
        lighting: atmosphere.lighting || "",
        visual_effects: Array.isArray(atmosphere.visual_effects) ? atmosphere.visual_effects : [],
        sound_cues: Array.isArray(atmosphere.sound_cues) ? atmosphere.sound_cues : []
      }
    }
  }, location.origin);
  $("engineBridgeStatus").textContent = "ND AI scene instruction → existing Three.js engine: " + motion + " / " + expression;
  frame.scrollIntoView({ behavior: "smooth", block: "center" });
}

window.addEventListener("message", (event) => {
  if (event.origin !== location.origin || event.source !== $("engineStageFrame")?.contentWindow) return;
  if (event.data?.type === "nd-engine:ready") {
    state.engineReady = true;
    $("engineBridgeStatus").textContent = "පවතින ND ENGINE 3D runtime එක සාර්ථකව සම්බන්ධයි.";
  }
  if (event.data?.type === "nd-engine:applied") {
    $("engineBridgeStatus").textContent = "ND AI විසින් තේරුම්ගත් scene performance එක පවතින Engine එකට යොමු කළා.";
  }
  if (event.data?.type === "nd-engine:cast-ready") {
    const actors = Array.isArray(event.data.actors) ? event.data.actors : [];
    state.engineActors = actors;
    $("engineBridgeStatus").textContent = "Premium 3D Cast: " + actors.length + " independent rig(s) registered.";
  }
  if (event.data?.type === "nd-engine:timeline-progress") {
    const progress = Math.round((Number(event.data.index) / Math.max(1, Number(event.data.total))) * 100);
    setProgress(35 + progress * 0.44, "ND ENGINE shot " + event.data.index + "/" + event.data.total);
  }
  if (event.data?.type === "nd-engine:timeline-error") {
    state.pendingEngineRender?.reject(new Error(event.data.error || "ND ENGINE timeline failed."));
  }
  if (event.data?.type === "nd-engine:recording-ready" && event.data.blob instanceof Blob) {
    state.pendingEngineRender?.resolve(event.data.blob);
  }
});

function bindEvents() {
  $("planConsent").addEventListener("change", updatePlanButton);
  $("createPlanBtn").addEventListener("click", createStoryPlan);
  $("generateMovieBtn").addEventListener("click", generateMovie);
  $("paidConsent").addEventListener("change", updateGenerateButton);
  $("newMovieBtn").addEventListener("click", resetStudio);
  $("resolutionSelect").addEventListener("change", () => {
    if (state.plan) renderPlan(state.plan);
  });
}

bindEvents();
checkServices();
