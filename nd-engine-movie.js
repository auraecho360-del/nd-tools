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
  servicesReady: false,
  engineReady: false,
  engineActors: [],
  pendingEngineRender: null,
  outputConfig: { durationSeconds: 60, resolution: "720p", aspectRatio: "16:9" }
};

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkServices();
});

function updatePlanButton() {
  const button = $("createPlanBtn");
  if (!button) return;
  button.disabled = !state.servicesReady || !$("planConsent").checked || state.isGenerating;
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
  const headers = {};
  if (!(options.body instanceof FormData) && options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(ND_API + path, {
    method: options.method || "GET",
    headers,
    body: options.body instanceof FormData ? options.body : (options.body === undefined ? undefined : JSON.stringify(options.body)),
    signal: options.signal
  });

  const type = response.headers.get("content-type") || "";
  if (!response.ok) {
    const data = type.includes("application/json") ? await response.json().catch(() => ({})) : { error: await response.text().catch(() => "") };
    throw new Error(data.error || data.message || ("Service error: HTTP " + response.status));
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
    if (!data.enabled || !data.guest_access) {
      state.servicesReady = false;
      $("serviceStatus").textContent = "Guest access is disabled";
      $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#ffb36b";
      status($("planStatus"), "Account login is not required. Enable ND ENGINE Guest Mode in the Worker settings.", "error");
      updatePlanButton();
      return;
    }
    if (!data.screenplay_ai) throw new Error("The ND AI model binding is not configured in the Cloudflare Worker.");
    state.voices = [];
    if (data.elevenlabs_configured) {
      try {
        const voiceData = await api("/api/movie/voices");
        state.voices = Array.isArray(voiceData.voices) ? voiceData.voices : [];
      } catch (voiceError) {
        console.warn("Optional ElevenLabs voices unavailable:", voiceError);
      }
    }
    state.servicesReady = true;
    $("serviceStatus").textContent = "ND ENGINE Guest Mode · No account login required";
    $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#71efc3";
    status($("planStatus"), state.voices.length
      ? "Story planning is ready. Voice generation is optional; silent 3D movie rendering is supported."
      : "Story planning is ready. Silent 3D movie rendering is available without an external voice service.");
    updatePlanButton();
  } catch (error) {
    state.servicesReady = false;
    $("serviceStatus").textContent = "Service connection needs attention";
    $("serviceStatus").parentElement.querySelector(".live-dot").style.background = "#ff8585";
    status($("planStatus"), error.message, "error");
    updatePlanButton();
  }
}

function createVoiceSelect(character, index) {
  const label = document.createElement("label");
  label.textContent = "Character Voice";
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
  $("generateMovieBtn").disabled = !state.plan || state.isGenerating;
  if (!state.plan) status($("generationStatus"), "Create a movie plan first.");
  else status($("generationStatus"), "No account login required. Character voices are optional; the ND ENGINE renders the 3D movie.", "good");
}

function renderPlan(plan) {
  state.plan = plan;
  state.characterImages.clear();
  state.voiceAssignments.clear();
  $("movieTitle").textContent = plan.movie_title;
  $("movieLogline").textContent = plan.logline || plan.visual_style || "";
  $("shotCount").textContent = plan.shots.length + " scenes";
  const characterGrid = $("characterGrid");
  characterGrid.replaceChildren();

  plan.characters.forEach((character, index) => {
    const card = document.createElement("article");
    card.className = "character-card";
    const art = document.createElement("div");
    art.className = "character-art";
    art.textContent = "Character reference image pending";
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
    note.textContent = character.voice_description || "Voice not assigned";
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
    time.textContent = shot.seconds + " sec";
    top.append(title, time);
    const action = document.createElement("p");
    action.className = "shot-description";
    action.textContent = shot.action || shot.visual_prompt;
    card.append(top, action);
    if (shot.speaker_id && shot.dialogue) {
      const speaker = byId.get(shot.speaker_id);
      const pill = document.createElement("span");
      pill.className = "speaker-pill";
      pill.textContent = "Speaking: " + (speaker?.name || shot.speaker_id);
      const dialogue = document.createElement("p");
      dialogue.className = "shot-dialogue";
      dialogue.textContent = "“" + shot.dialogue + "”";
      card.append(pill, dialogue);
    } else {
      const silent = document.createElement("span");
      silent.className = "speaker-pill";
      silent.textContent = "No dialogue in this scene";
      card.append(silent);
    }
    const preview = document.createElement("button");
    preview.type = "button";
    preview.className = "secondary-button";
    preview.textContent = "Preview in the existing 3D engine";
    preview.addEventListener("click", () => previewShotInExistingEngine(shot));
    card.appendChild(preview);
    shotList.appendChild(card);
  });

  updateGenerateButton();
  reveal("planPanel");
  $("planPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function readPromptSettings(prompt) {
  const text = String(prompt || "");
  let durationSeconds = 60;
  const minuteMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:minutes?|mins?|min)\b/i);
  const secondMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:-\s*)?(?:seconds?|secs?|sec)\b/i);
  const sinhalaMinutes = text.match(/(\d+(?:\.\d+)?)\s*විනාඩි/);
  const sinhalaSeconds = text.match(/(\d+(?:\.\d+)?)\s*තත්පර/);
  const minutes = minuteMatch ? Number(minuteMatch[1]) : (sinhalaMinutes ? Number(sinhalaMinutes[1]) : 0);
  const seconds = secondMatch ? Number(secondMatch[1]) : (sinhalaSeconds ? Number(sinhalaSeconds[1]) : 0);
  if (minuteMatch || secondMatch || sinhalaMinutes || sinhalaSeconds) {
    durationSeconds = Math.round(minutes * 60 + seconds);
  }
  if (durationSeconds < 60 || durationSeconds > 600) throw new Error("Movie duration must be between 1 and 10 minutes.");
  let resolution = "720p";
  const qualityMatch = text.match(/\b(480p|720p|1080p|1440p|2160p|4k|8k)\b/i);
  if (qualityMatch) {
    const requested = qualityMatch[1].toLowerCase();
    if (requested !== "480p" && requested !== "720p") throw new Error("This version supports up to 720p. Please request 720p or 480p.");
    resolution = requested;
  }
  return { durationSeconds, resolution, aspectRatio: $("aspectSelect").value || "16:9" };
}

async function createStoryPlan() {
  const prompt = $("moviePrompt").value.trim();
  if (!$("planConsent").checked) {
    status($("planStatus"), "Confirm permission from the account owner or parent/guardian before using AI service quota.", "error");
    return;
  }
  if (!prompt) {
    status($("planStatus"), "Enter a movie idea first.", "error");
    return;
  }
  let promptSettings;
  try { promptSettings = readPromptSettings(prompt); }
  catch (error) { status($("planStatus"), error.message, "error"); return; }
  state.outputConfig = promptSettings;
  $("resolutionSelect").value = promptSettings.resolution;
  $("createPlanBtn").disabled = true;
  status($("planStatus"), "Smart Prompt is creating the screenplay, characters, and scene plan…");
  hide("planPanel");
  try {
    const planResponse = await api("/api/movie/plan", {
      method: "POST",
      body: { prompt, duration_seconds: promptSettings.durationSeconds }
    });
    renderPlan(planResponse.plan);
    status($("planStatus"), "The screenplay and scene plan are ready.", "good");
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
    logProgress("Creating character reference: " + character.name);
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
      throw new Error("Could not create a character reference for " + character.name + ".");
    }
    state.characterImages.set(character.id, response.image);
    const art = document.querySelector('[data-character-art="' + CSS.escape(character.id) + '"]');
    if (art) {
      const img = document.createElement("img");
      img.src = response.image;
      img.alt = character.name;
      art.replaceChildren(img);
    }
    setProgress(5 + index / state.plan.characters.length * 10, character.name + " character reference ready");
    logProgress(character.name + " character reference ready.", "done");
  }
}

async function generateVoiceForShot(shot) {
  const voiceId = state.voiceAssignments.get(shot.speaker_id);
  if (!voiceId) {
    const character = state.plan.characters.find(c => c.id === shot.speaker_id);
    throw new Error("No voice is assigned to " + (character?.name || "this character") + ".");
  }
  const audioBlob = await api("/api/movie/tts", {
    method: "POST",
    body: { voice_id: voiceId, text: shot.dialogue, emotion: shot.emotion || "neutral" }
  });
  if (!(audioBlob instanceof Blob) || !audioBlob.size) throw new Error("Dialogue voice generation failed.");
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
  if (!clip.video_url) throw new Error("Scene " + (index + 1) + " did not return a video clip.");
  return clip.video_url;
}

async function makeLipSyncedVideo(videoUrl, audioFile, shot) {
  const form = new FormData();
  form.append("video_url", videoUrl);
  form.append("audio_file", audioFile, audioFile.name);
  const job = await api("/api/movie/lipsync", { method: "POST", body: form });
  if (!job.lipsync_id) throw new Error("Could not start the lip-sync job.");
  logProgress("Lip-sync started: " + shot.scene_title);
  for (let attempt = 0; attempt < 90; attempt++) {
    await sleep(10000);
    const result = await api("/api/movie/lipsync/" + encodeURIComponent(job.lipsync_id));
    if (result.status === "completed" && result.synced_video_url) return result.synced_video_url;
    if (result.status === "failed" || result.status === "rejected") {
      throw new Error("Lip-sync failed (" + result.status + "): " + (result.error || "This scene could not be processed."));
    }
    $("progressLabel").textContent = "Processing lip-sync… " + result.status;
  }
  throw new Error("Lip-sync timed out. Please try again.");
}

async function downloadRemoteVideo(url) {
  const proxy = ND_API + "/api/movie/media?url=" + encodeURIComponent(url);
  const response = await fetch(proxy);
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Could not download the video scene.");
  }
  return response.blob();
}

async function getFFmpeg() {
  if (state.ffmpeg) return state.ffmpeg;
  $("progressLabel").textContent = "Preparing the movie editor…";
  const [{ FFmpeg }, { toBlobURL }] = await Promise.all([
    import("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js"),
    import("https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js")
  ]);
  const ffmpeg = new FFmpeg();
  ffmpeg.on("log", ({ message }) => {
    if (message && /error|failed/i.test(message)) $("progressLabel").textContent = message.slice(0, 120);
  });
  ffmpeg.on("progress", ({ progress }) => {
    if (Number.isFinite(progress)) $("progressLabel").textContent = "Combining video scenes… " + Math.round(progress * 100) + "%";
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
    setProgress(78 + ((i + 1) / clipItems.length) * 16, "Combining scene " + (i + 1) + "/" + clipItems.length + "…");
    logProgress("Downloading video scene: " + (i + 1) + "/" + clipItems.length);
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
        else logProgress("Scene " + (i + 1) + ": background audio could not be mixed; using dialogue audio.");
      } catch (error) {
        logProgress("Scene " + (i + 1) + ": could not add background audio.");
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
  $("progressLabel").textContent = "Preparing the final MP4 file…";
  let exit = await ffmpeg.exec(["-f", "concat", "-safe", "0", "-i", "concat-list.txt", "-c", "copy", "-movflags", "+faststart", "nd-engine-final.mp4"]);
  if (exit !== 0) {
    logProgress("A codec mismatch was found while combining scenes. Re-encoding…");
    exit = await ffmpeg.exec([
      "-f", "concat", "-safe", "0", "-i", "concat-list.txt",
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "25",
      "-c:a", "aac", "-b:a", "128k", "-pix_fmt", "yuv420p",
      "-movflags", "+faststart", "nd-engine-final.mp4"
    ]);
  }
  if (exit !== 0) throw new Error("Could not combine all scenes into one MP4 video.");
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
  frame.contentWindow.postMessage({ type: "nd-engine:configure-output", resolution: state.outputConfig.resolution, aspect_ratio: state.outputConfig.aspectRatio }, location.origin);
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
  $("progressLabel").textContent = "Converting the ND ENGINE recording to MP4…";
  const exit = await ffmpeg.exec([
    "-i", "nd-engine-capture.webm",
    "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28", "-threads", "2",
    "-c:a", "aac", "-b:a", "96k", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", "nd-engine-final.mp4"
  ]);
  if (exit !== 0) throw new Error("Could not convert the ND ENGINE recording to MP4.");
  const output = await ffmpeg.readFile("nd-engine-final.mp4");
  try { await ffmpeg.deleteFile("nd-engine-capture.webm"); } catch (_) {}
  return new Blob([output.buffer.slice(output.byteOffset, output.byteOffset + output.byteLength)], { type: "video/mp4" });
}

async function generateMovie() {
  if (state.isGenerating || !state.plan) return;
  state.outputConfig.aspectRatio = $("aspectSelect").value || "16:9";
  state.isGenerating = true;
  $("generateMovieBtn").disabled = true;
  $("createPlanBtn").disabled = true;
  reveal("progressPanel");
  $("progressLog").replaceChildren();
  setProgress(0, "Preparing the existing ND ENGINE…");
  try {
    const frame = $("engineStageFrame");
    if (!frame?.contentWindow) throw new Error("The ND ENGINE 3D stage is not open.");
    frame.contentWindow.postMessage({ type: "nd-engine:configure-output", resolution: state.outputConfig.resolution, aspect_ratio: state.outputConfig.aspectRatio }, location.origin);
    frame.contentWindow.postMessage({ type: "nd-engine:audio-unlock" }, location.origin);
    await waitForEngineReady();
    const loaded = Array.isArray(state.engineActors) ? state.engineActors : [];
    const primary = loaded.find((actor) => actor.primary);
    const extrasById = new Map(loaded.filter((actor) => !actor.primary).map((actor) => [actor.id, actor]));
    const missing = state.plan.characters.slice(1).filter((character) => !extrasById.has(character.id));
    const unrigged = [];
    if (primary && Number(primary.bones) < 1) unrigged.push("char-1.glb (rig skeleton missing)");
    for (const character of state.plan.characters.slice(1)) {
      const actor = extrasById.get(character.id);
      if (actor && Number(actor.bones) < 1) unrigged.push(character.id + ".glb (rig skeleton missing)");
    }
    if (!primary || primary.id !== "char-1" || missing.length || unrigged.length) {
      const needed = missing.map((character) => character.id + ".glb");
      throw new Error("Every movie character needs a rigged GLB model. The lead must be char-1.glb. Please load: " + [...needed, ...unrigged].join(", "));
    }
    loaded.filter((actor) => Number(actor.clips) < 1).forEach((actor) =>
      logProgress(actor.id + ": no embedded animation clips; procedural fallback motion will be used."));
    logProgress("3D character models are ready. No hosted video-generation API is used.", "done");

    const audioByShot = new Map();
    const spokenShots = state.plan.shots.filter((shot) => shot.speaker_id && shot.dialogue && state.voiceAssignments.get(shot.speaker_id));
    for (let index = 0; index < spokenShots.length; index += 1) {
      const shot = spokenShots[index];
      setProgress(8 + ((index + 1) / Math.max(1, spokenShots.length)) * 22, "Preparing optional character voice " + (index + 1) + "/" + spokenShots.length + "…");
      try {
        audioByShot.set(shot.id, await generateVoiceForShot(shot));
        logProgress(shot.scene_title + ": optional voice audio is ready.", "done");
      } catch (voiceError) {
        logProgress(shot.scene_title + ": voice service unavailable; this shot will render silently.");
      }
    }
    const commands = state.plan.shots.map((shot) => buildEngineShotCommand(shot, audioByShot.get(shot.id) || null));
    logProgress("Sending all shots to the existing ND ENGINE 3D timeline…", "done");
    setProgress(35, "Rendering the movie with the Three.js ND ENGINE…");
    const webmBlob = await renderWithExistingEngine(commands);
    logProgress("ND ENGINE timeline recording received.", "done");
    setProgress(82, "Preparing the MP4 file…");
    const finalBlob = await convertEngineCaptureToMp4(webmBlob);
    if (state.finalUrl) URL.revokeObjectURL(state.finalUrl);
    state.finalUrl = URL.createObjectURL(finalBlob);
    $("finalVideo").src = state.finalUrl;
    $("downloadFinal").href = state.finalUrl;
    $("downloadFinal").download = (state.plan.movie_title || "ND-ENGINE-Movie").replace(/[^\w\-]+/g, "-") + ".mp4";
    setProgress(100, "Your movie is ready!");
    reveal("outputPanel");
    $("outputPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    logProgress("MP4 rendered with the existing ND ENGINE animation runtime.", "done");
    status($("generationStatus"), "ND ENGINE movie render completed successfully.", "good");
  } catch (error) {
    console.error("ND ENGINE movie generation failed:", error);
    if (state.pendingEngineRender) state.pendingEngineRender.reject(error);
    logProgress(error.message, "error");
    status($("generationStatus"), error.message, "error");
    $("progressLabel").textContent = "Generation stopped";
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
  status($("planStatus"), "Enter a new movie idea.");
}

function previewShotInExistingEngine(shot) {
  const frame = $("engineStageFrame");
  if (!frame?.contentWindow) {
    status($("planStatus"), "The ND ENGINE 3D runtime is not ready yet.", "error");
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
    $("engineBridgeStatus").textContent = "The existing ND ENGINE 3D runtime is connected.";
  }
  if (event.data?.type === "nd-engine:applied") {
    $("engineBridgeStatus").textContent = "The interpreted scene performance was sent to the existing engine.";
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
  $("newMovieBtn").addEventListener("click", resetStudio);
}

bindEvents();
checkServices();
