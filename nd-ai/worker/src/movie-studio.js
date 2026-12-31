const ELEVENLABS_BASE = "https://api.elevenlabs.io";
const VIDEO_MODEL = "xai/grok-imagine-video";
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const GUEST_ROUTE_LIMITS = Object.freeze({
  "/api/movie/enhance-prompt": { max: 3, windowMs: 60 * 60 * 1000 },
  "/api/movie/plan": { max: 3, windowMs: 60 * 60 * 1000 },
  "/api/movie/character-image": { max: 8, windowMs: 60 * 60 * 1000 },
  "/api/movie/voices": { max: 30, windowMs: 60 * 60 * 1000 },
  "/api/movie/tts": { max: 40, windowMs: 60 * 60 * 1000 },
  "/api/movie/clip": { max: 3, windowMs: 60 * 60 * 1000 },
  "/api/movie/lipsync": { max: 4, windowMs: 60 * 60 * 1000 },
  "/api/movie/lipsync-status": { max: 60, windowMs: 60 * 60 * 1000 },
  "/api/movie/media": { max: 10, windowMs: 60 * 60 * 1000 },
  "__all__": { max: 120, windowMs: 60 * 60 * 1000 }
});
const guestRequestBuckets = new Map();
let lastGuestBucketCleanup = 0;

function isTrueFlag(value) {
  return String(value || "").trim().toLowerCase() === "true";
}

function getMovieEngineAccess(env) {
  return {
    engineEnabled: isTrueFlag(env.ND_ENGINE_ENABLED),
    guestEnabled: isTrueFlag(env.ND_ENGINE_GUEST_ENABLED)
  };
}

function getMovieAllowedOrigins(env) {
  const configured = typeof env.ND_ENGINE_ALLOWED_ORIGINS === "string"
    ? env.ND_ENGINE_ALLOWED_ORIGINS.split(",").map(value => value.trim()).filter(Boolean)
    : [];
  return configured.length ? configured : ["https://auraecho360-del.github.io"];
}

function checkGuestBucket(ip, routeKey, rule, now) {
  const key = ip + "|" + routeKey;
  let bucket = guestRequestBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) bucket = { count: 0, resetAt: now + rule.windowMs };
  if (bucket.count >= rule.max) {
    return {
      error: "ND ENGINE guest usage limit reached. Please try again later.",
      retry_after_seconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
    };
  }
  bucket.count += 1;
  guestRequestBuckets.set(key, bucket);
  return null;
}

function checkGuestRateLimit(ip, route) {
  const now = Date.now();
  const allLimit = checkGuestBucket(ip, "__all__", GUEST_ROUTE_LIMITS.__all__, now);
  if (allLimit) return movieJson(allLimit, 429);

  const routeKey = route.startsWith("/api/movie/lipsync/")
    ? "/api/movie/lipsync-status"
    : route;
  const rule = GUEST_ROUTE_LIMITS[routeKey];
  if (rule) {
    const limited = checkGuestBucket(ip, routeKey, rule, now);
    if (limited) return movieJson(limited, 429);
  }

  if (guestRequestBuckets.size > 2500 && now - lastGuestBucketCleanup > 60_000) {
    lastGuestBucketCleanup = now;
    for (const [key, bucket] of guestRequestBuckets) {
      if (bucket.resetAt <= now) guestRequestBuckets.delete(key);
    }
  }
  return null;
}

function movieJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Content-Type, Authorization",
      "cache-control": "no-store"
    }
  });
}

function movieAudio(bytes, contentType = "audio/mpeg") {
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": contentType,
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Content-Type, Authorization",
      "cache-control": "no-store"
    }
  });
}

function getElevenKey(env) {
  return typeof env.ELEVENLABS_API_KEY === "string" ? env.ELEVENLABS_API_KEY.trim() : "";
}

function extractModelText(result) {
  const raw = result?.choices?.[0]?.message?.content
    ?? result?.result?.choices?.[0]?.message?.content
    ?? result?.response
    ?? result?.output_text
    ?? result?.result?.response
    ?? result?.result?.output_text
    ?? "";
  return typeof raw === "string"
    ? raw.trim()
    : Array.isArray(raw)
      ? raw.map(part => typeof part === "string" ? part : (part?.text || part?.content || "")).join("\n").trim()
      : "";
}

function parseModelJson(raw) {
  const cleaned = String(raw || "")
    .replace(/^\uFEFF/, "")
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  try { return JSON.parse(cleaned); } catch (_) {}
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first >= 0 && last > first) return JSON.parse(cleaned.slice(first, last + 1));
  throw new Error("The movie plan was not valid JSON.");
}

function allowedMediaUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  const allowed = ["cloudfront.net", "aig.cloudflare.com", "r2.dev", "r2.cloudflarestorage.com", "cloudflarestorage.com", "elevenlabs.io", "elevenlabs-cdn.com", "cdn.elevenlabs.io", "storage.googleapis.com", "amazonaws.com"];
  if (!allowed.some(domain => host === domain || host.endsWith("." + domain))) return null;
  return url;
}

const FALLBACK_BRIEF_QUESTIONS = [
  {
    id: "ending",
    label: "අවසානය",
    question: "චිත්‍රපටය අවසන් විය යුත්තේ කෙසේද?",
    options: ["වීරෝදාර ජයග්‍රහණයක්", "හද කම්පා කරන අවසානයක්", "අනපේක්ෂිත හැරවුමක්"]
  },
  {
    id: "pacing",
    label: "කතාවේ වේගය",
    question: "කතාවේ වේගය කෙබඳුද?",
    options: ["වේගවත් ක්‍රියාදාමය", "මධ්‍යම වේගය, සංවාද බහුල", "සෙමින් ගැඹුරු ගවේෂණය"]
  },
  {
    id: "world",
    label: "ලෝකය",
    question: "කතාව ගොඩනැගෙන ලෝකය කුමක්ද?",
    options: ["අද්භූත මායා ලෝකයක්", "අනාගත නගරයක්", "පැරණි ගම්මානයක්"]
  },
  {
    id: "dialogue",
    label: "දෙබස්",
    question: "සිංහල දෙබස් කොපමණ ප්‍රමාණයක් තිබිය යුතුද?",
    options: ["කෙටි, තීරණාත්මක වාක්‍ය", "සාමාන්‍ය සංවාද", "දිගු චරිත කථන"]
  }
];

function normalizeBriefQuestion(item, index) {
  const rawOptions = Array.isArray(item?.options) ? item.options : [];
  const options = rawOptions.map(option => String(option ?? "").trim()).filter(Boolean).slice(0, 4);
  if (options.length < 2) return null;
  const answerCandidate = String(item?.answer ?? "").trim();
  return {
    id: String(item?.id || "detail-" + (index + 1)).slice(0, 40),
    label: String(item?.label || "අමතර තෝරාගැනීම").slice(0, 60),
    question: String(item?.question || "මෙයට ඔබට කැමති විකල්පය තෝරන්න.").slice(0, 180),
    options,
    answer: options.includes(answerCandidate) ? answerCandidate : options[0]
  };
}

function normalizeBriefQuestions(list) {
  const questions = [];
  const seen = new Set();
  for (const [index, item] of (Array.isArray(list) ? list : []).entries()) {
    const normalized = normalizeBriefQuestion(item, index);
    if (!normalized || seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    questions.push(normalized);
    if (questions.length >= 5) break;
  }
  for (const fallback of FALLBACK_BRIEF_QUESTIONS) {
    if (questions.length >= 4) break;
    if (seen.has(fallback.id)) continue;
    seen.add(fallback.id);
    questions.push({ ...fallback, answer: fallback.options[0] });
  }
  return questions;
}

function normalizeBrief(brief) {
  const raw = brief && typeof brief === "object" ? brief : {};
  const characters = (Array.isArray(raw.characters) ? raw.characters : []).map((character, index) => ({
    id: String(character?.id || "character-" + (index + 1)).slice(0, 40),
    name: String(character?.name || "Character " + (index + 1)).slice(0, 80),
    role: String(character?.role || "").slice(0, 120),
    personality: String(character?.personality || "").slice(0, 300),
    appearance: String(character?.appearance || "").slice(0, 700),
    voice_description: String(character?.voice_description || "").slice(0, 200)
  })).slice(0, 8);
  const shotPlan = (Array.isArray(raw.shot_plan) ? raw.shot_plan : []).map((shot, index) => ({
    index: index + 1,
    scene_title: String(shot?.scene_title || "Scene " + (index + 1)).slice(0, 100),
    seconds: Math.max(5, Math.min(15, Math.round(Number(shot?.seconds) || 10))),
    action: String(shot?.action || "").slice(0, 500),
    camera: String(shot?.camera || "").slice(0, 200),
    speaker: shot?.speaker == null ? null : String(shot.speaker).slice(0, 80),
    dialogue: typeof shot?.dialogue === "string" && shot.dialogue.trim() ? shot.dialogue.trim().slice(0, 400) : null,
    emotion: String(shot?.emotion || "").slice(0, 40)
  })).slice(0, 16);
  return {
    enhanced_prompt: String(raw.enhanced_prompt || "").trim().slice(0, 4500),
    movie_title: String(raw.movie_title || "").slice(0, 120),
    genre: String(raw.genre || "").slice(0, 80),
    tone: String(raw.tone || "").slice(0, 80),
    setting: String(raw.setting || "").slice(0, 300),
    logline: String(raw.logline || "").slice(0, 500),
    target_audience: String(raw.target_audience || "").slice(0, 120),
    visual_style: String(raw.visual_style || "cinematic original 3D animation").slice(0, 300),
    sound_design: String(raw.sound_design || "").slice(0, 300),
    notes: (Array.isArray(raw.notes) ? raw.notes : []).map(note => String(note ?? "").trim()).filter(Boolean).slice(0, 6).map(note => note.slice(0, 220)),
    characters,
    shot_plan: shotPlan,
    missing_details: normalizeBriefQuestions(raw.missing_details)
  };
}

async function handleEnhancePrompt(request, env) {
  if (!env.AI) return movieJson({ error: "ND AI prompt service is not configured." }, 503);
  let body;
  try { body = await request.json(); } catch { return movieJson({ error: "Valid JSON is required." }, 400); }
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const durationSeconds = Number(body.duration_seconds || 300);
  if (!prompt || prompt.length > 5000) return movieJson({ error: "Enter a movie idea of up to 5,000 characters." }, 400);
  if (!Number.isInteger(durationSeconds) || durationSeconds < 60 || durationSeconds > 600) {
    return movieJson({ error: "Choose a movie duration between 1 and 10 minutes." }, 400);
  }
  const aspectRatio = ["16:9", "9:16", "1:1"].includes(body.aspect_ratio) ? body.aspect_ratio : "16:9";
  const resolution = body.resolution === "720p" ? "720p" : "480p";
  const extra = typeof body.extra_instructions === "string" ? body.extra_instructions.trim().slice(0, 600) : "";
  const choices = (Array.isArray(body.choices) ? body.choices : [])
    .map(choice => ({
      label: String(choice?.label || "").slice(0, 60),
      answer: String(choice?.answer || "").slice(0, 80)
    }))
    .filter(choice => choice.label && choice.answer)
    .slice(0, 8);

  const system = [
    "You are the AI Director and prompt architect inside ND ENGINE, an animated film studio.",
    "You receive a short film idea and must turn it into a complete, production-ready film brief that keeps the user's original idea intact.",
    "Return ONLY valid JSON, without markdown.",
    "All user-facing story text (enhanced_prompt, logline, genre, tone, setting, movie_title, labels, questions, options, dialogue, notes) must be natural Sinhala Unicode (si-LK). Keep visual_style, camera, appearance, personality as concise English production terms.",
    "Keep all spoken dialogue in Sinhala Unicode, never English, and never add a narrator.",
    "Fill in details the user did not specify: genre, tone, setting, time period, atmosphere, visual style, story arc (beginning, conflict, climax, resolution), 2 to 5 characters with stable names, distinct appearance and voice descriptions, production design, sound design, and a scene-by-scene outline.",
    "The confirmed settings are part of the brief: duration " + durationSeconds + " seconds, aspect ratio " + aspectRatio + ", video quality " + resolution + ". The outline must have enough scenes to cover the full duration with 5 to 15 seconds per scene, and every scene must contain at most ONE speaking character.",
    "List the important details the user did not specify as missing_details: 3 to 5 short questions in Sinhala, each with a label, a question and 2 to 4 concrete Sinhala options, where answer is the option you recommend for this film.",
    "enhanced_prompt must be one self-contained Sinhala director's brief of up to 3,800 characters that repeats the original idea, the confirmed settings, the story arc, the characters and their stable appearance, the visual style, the Sinhala dialogue requirement and the continuity rules so it can be sent to a storyboard engine unchanged.",
    "Keep the film suitable for a general family audience, original and non-infringing. Never ask for or include any personal data, contact details, passwords or API keys.",
    "JSON schema: {movie_title:string, genre:string, tone:string, setting:string, logline:string, target_audience:string, visual_style:string, sound_design:string, enhanced_prompt:string, notes:string[], characters:[{id:string, name:string, role:string, personality:string, appearance:string, voice_description:string}], shot_plan:[{scene_title:string, seconds:number, action:string, camera:string, speaker:string|null, dialogue:string|null, emotion:string}], missing_details:[{id:string, label:string, question:string, options:string[], answer:string}]}"
  ].join(" ");

  const userLines = [
    "Create the complete AI Director brief for this film idea. Target duration: " + durationSeconds + " seconds. Aspect ratio: " + aspectRatio + ". Quality: " + resolution + ".",
    "Film idea: " + prompt
  ];
  if (choices.length) {
    userLines.push("The user already approved these choices, keep them: " + choices.map(choice => choice.label + " = " + choice.answer).join("; ") + ".");
  }
  if (extra) userLines.push("Extra instructions from the user: " + extra);

  try {
    const result = await env.AI.run(env.ND_ENGINE_SCRIPT_MODEL || "@cf/google/gemma-4-26b-a4b-it", {
      messages: [
        { role: "system", content: system },
        { role: "user", content: userLines.join(" ") }
      ],
      max_completion_tokens: 4096,
      temperature: 0.6,
      chat_template_kwargs: { enable_thinking: false }
    });
    const brief = normalizeBrief(parseModelJson(extractModelText(result)));
    if (!brief.enhanced_prompt) {
      throw new Error("The AI Director brief did not include a prompt.");
    }
    return movieJson({ ok: true, brief, settings: { duration_seconds: durationSeconds, aspect_ratio: aspectRatio, resolution } });
  } catch (error) {
    console.error("ND ENGINE prompt enhance failed:", String(error?.message || error).slice(0, 500));
    return movieJson({ error: "ND AI could not prepare the smart prompt. Try again with a little more detail." }, 502);
  }
}

async function handlePlan(request, env) {
  if (!env.AI) return movieJson({ error: "ND AI story service is not configured." }, 503);
  let body;
  try { body = await request.json(); } catch { return movieJson({ error: "Valid JSON is required." }, 400); }
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const durationSeconds = Number(body.duration_seconds || 600);
  if (!prompt || prompt.length > 5000) return movieJson({ error: "Enter a movie idea of up to 5,000 characters." }, 400);
  if (!Number.isInteger(durationSeconds) || durationSeconds < 60 || durationSeconds > 600) {
    return movieJson({ error: "Choose a movie duration between 1 and 10 minutes." }, 400);
  }

  const system = [
    "You are the screenplay, character-continuity and storyboard engine inside ND ENGINE.",
    "Create an original animated film from the user's idea. Return ONLY valid JSON, without markdown.",
    "All spoken dialogue must be natural Sinhala Unicode (si-LK). Never create English dialogue. Do not add a narrator.",
    "Create a character bible with stable IDs and names. Write appearance and reference_prompt as detailed English image-generation descriptions covering face, hair, body proportions, clothing, signature colors and unique accessories. Write voice_description in Sinhala. Keep every character clearly distinguishable.",
    "Create a list of shots in strict chronological order. Each shot must be 5 to 15 seconds because the video generator has a 15-second per-shot limit. For a 10-minute movie create 40 to 60 shots; for shorter movies create enough shots to cover the requested full runtime.",
    "For dialogue shots, include exactly ONE speaking character in speaker_id and one short dialogue line in Sinhala. Other visible characters must remain silent in that shot. Split conversations into separate reverse-angle shots so speaker assignment and lip sync cannot become confused.",
    "For action or establishing shots with no spoken dialogue, set speaker_id and dialogue to null.",
    "For each shot create a detailed visual_prompt in English for a cinematic 3D animated video model. Include the fixed appearance details of every visible character. Return scene_title and action in Sinhala, but keep visual_prompt and camera in English. Keep the active speaker front-facing, well lit, with an unobstructed mouth during dialogue shots. Prefer a single-character shot for each line of dialogue. Avoid quick cuts during dialogue.",
    "Never change a character's design, clothes, face, proportions or colors between shots. Reuse the exact same character IDs and descriptions.",
    "The total shot duration should closely match the requested duration. Use many connected shots, not a summary. Prefer 5-15 seconds per shot and enough shots to cover the full runtime.",
    "JSON schema: {movie_title:string, logline:string, visual_style:string, characters:[{id:string,name:string,appearance:string,reference_prompt:string,voice_description:string}], shots:[{id:string,scene_title:string,seconds:number,visual_prompt:string,camera:string,action:string,character_ids:string[],speaker_id:string|null,dialogue:string|null,emotion:string|null}]}",
    "Use 2 to 6 main characters unless the story genuinely needs more. Use at least ceil(duration_seconds/15) shots and enough shots to cover the full runtime; for 600 seconds aim for about 50 shots. Every speaker_id and character_ids entry must match a character id. Do not put multiple speakers in one shot."
  ].join(" ");

  try {
    const result = await env.AI.run(env.ND_ENGINE_SCRIPT_MODEL || "@cf/google/gemma-4-26b-a4b-it", {
      messages: [
        { role: "system", content: system },
        { role: "user", content: "Create a complete animated movie plan for this idea. Target duration: " + durationSeconds + " seconds. Dialogue language: Sinhala only. Story idea: " + prompt }
      ],
      max_completion_tokens: 8192,
      temperature: 0.65,
      chat_template_kwargs: { enable_thinking: false }
    });
    const plan = parseModelJson(extractModelText(result));
    if (!Array.isArray(plan.characters) || !Array.isArray(plan.shots) || !plan.characters.length || !plan.shots.length) {
      throw new Error("The movie plan is missing characters or shots.");
    }
    if (plan.characters.length > 8 || plan.shots.length > 80) throw new Error("The movie plan is too large. Please try a shorter or simpler story.");
    const characterIdsSet = new Set(plan.characters.map(character => String(character.id || "")).filter(Boolean));
    const shots = plan.shots.map((shot, index) => {
      const speakerId = shot.speaker_id == null ? null : String(shot.speaker_id);
      if (speakerId && !characterIdsSet.has(speakerId)) throw new Error("A shot refers to an unknown character.");
      const seconds = Math.max(5, Math.min(15, Math.round(Number(shot.seconds) || 10)));
      const dialogue = typeof shot.dialogue === "string" && shot.dialogue.trim() ? shot.dialogue.trim() : null;
      if (dialogue && !speakerId) throw new Error("A dialogue shot is missing its speaker.");
      if (dialogue && dialogue.length > 1600) throw new Error("A dialogue line is too long for one voice generation request.");
      const rawCharacterIds = Array.isArray(shot.character_ids) ? shot.character_ids.map(String) : (speakerId ? [speakerId] : []);
      const characterIds = [...new Set(rawCharacterIds)].filter(id => characterIdsSet.has(id)).slice(0, 8);
      if (speakerId && !characterIds.includes(speakerId)) characterIds.unshift(speakerId);
      return {
        id: String(shot.id || "shot-" + (index + 1)),
        scene_title: String(shot.scene_title || "Scene " + (index + 1)).slice(0, 100),
        seconds,
        visual_prompt: String(shot.visual_prompt || shot.action || "").slice(0, 1800),
        camera: String(shot.camera || "cinematic medium shot").slice(0, 300),
        action: String(shot.action || "").slice(0, 600),
        character_ids: characterIds,
        speaker_id: speakerId,
        dialogue,
        emotion: String(shot.emotion || "neutral").slice(0, 40)
      };
    });
    const minimumShots = Math.ceil(durationSeconds / 15);
    if (shots.length < minimumShots) throw new Error("The storyboard does not contain enough shots to cover the requested duration.");
    let remainingSeconds = durationSeconds - shots.reduce((sum, shot) => sum + shot.seconds, 0);
    if (remainingSeconds > 0) {
      for (const shot of shots) {
        const add = Math.min(remainingSeconds, 15 - shot.seconds);
        shot.seconds += add;
        remainingSeconds -= add;
        if (remainingSeconds <= 0) break;
      }
    } else if (remainingSeconds < 0) {
      for (const shot of shots) {
        const take = Math.min(-remainingSeconds, shot.seconds - 5);
        shot.seconds -= take;
        remainingSeconds += take;
        if (remainingSeconds >= 0) break;
      }
    }
    if (remainingSeconds !== 0) throw new Error("The storyboard shot lengths cannot fit the exact requested movie duration.");

    const characters = plan.characters.map((character, index) => ({
      id: String(character.id || "character-" + (index + 1)),
      name: String(character.name || "Character " + (index + 1)).slice(0, 80),
      appearance: String(character.appearance || "").slice(0, 900),
      reference_prompt: String(character.reference_prompt || character.appearance || "").slice(0, 1200),
      voice_description: String(character.voice_description || "").slice(0, 300)
    }));
    const finalIds = new Set(characters.map(c => c.id));
    if (shots.some(shot => shot.speaker_id && !finalIds.has(shot.speaker_id))) {
      throw new Error("The storyboard speaker IDs do not match the character list.");
    }
    return movieJson({
      ok: true,
      plan: {
        movie_title: String(plan.movie_title || "ND ENGINE Movie").slice(0, 120),
        logline: String(plan.logline || "").slice(0, 500),
        visual_style: String(plan.visual_style || "cinematic original 3D animation").slice(0, 300),
        target_duration_seconds: durationSeconds,
        estimated_duration_seconds: shots.reduce((sum, shot) => sum + shot.seconds, 0),
        characters,
        shots
      }
    });
  } catch (error) {
    console.error("ND ENGINE movie plan failed:", String(error?.message || error).slice(0, 500));
    return movieJson({ error: "ND AI could not create a complete storyboard. Try a more specific story idea." }, 502);
  }
}

async function handleCharacterImage(request, env) {
  if (!env.AI) return movieJson({ error: "ND AI image service is not configured." }, 503);
  let body;
  try { body = await request.json(); } catch { return movieJson({ error: "Valid JSON is required." }, 400); }
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > 1200) return movieJson({ error: "Enter a character image description of up to 1,200 characters." }, 400);
  try {
    const result = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt, steps: 4 });
    if (!result?.image) throw new Error("No character image was returned.");
    return movieJson({ ok: true, image: "data:image/jpeg;base64," + result.image, model: "FLUX.1 Schnell" });
  } catch (error) {
    console.error("ND ENGINE character image failed:", String(error?.message || error).slice(0, 350));
    return movieJson({ error: "The character reference image could not be created." }, 502);
  }
}

async function handleVoices(env) {
  const key = getElevenKey(env);
  if (!key) return movieJson({ error: "ElevenLabs is not connected. Add the ELEVENLABS_API_KEY secret to the nd-tools2 Worker." }, 503);
  try {
    const response = await fetch(ELEVENLABS_BASE + "/v2/voices?page_size=100", {
      headers: { "xi-api-key": key, "accept": "application/json" }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return movieJson({ error: "ElevenLabs voice list request failed.", detail: String(payload?.detail?.message || payload?.detail || response.status).slice(0, 250) }, response.status);
    const voices = Array.isArray(payload.voices) ? payload.voices : [];
    return movieJson({
      ok: true,
      voices: voices.map(voice => ({
        voice_id: String(voice.voice_id || ""),
        name: String(voice.name || "Voice"),
        category: String(voice.category || ""),
        labels: voice.labels || {},
        preview_url: voice.preview_url || null
      })).filter(voice => voice.voice_id)
    });
  } catch (error) {
    console.error("ND ENGINE ElevenLabs voices failed:", String(error?.message || error).slice(0, 300));
    return movieJson({ error: "Could not reach ElevenLabs voice service." }, 502);
  }
}

async function handleTts(request, env) {
  const key = getElevenKey(env);
  if (!key) return movieJson({ error: "ElevenLabs is not connected. Add the ELEVENLABS_API_KEY secret to the nd-tools2 Worker." }, 503);
  let body;
  try { body = await request.json(); } catch { return movieJson({ error: "Valid JSON is required." }, 400); }
  const voiceId = typeof body.voice_id === "string" ? body.voice_id.trim() : "";
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!/^[a-zA-Z0-9_-]{5,100}$/.test(voiceId)) return movieJson({ error: "Choose a valid character voice." }, 400);
  if (!text || text.length > 1600) return movieJson({ error: "Dialogue must contain 1 to 1,600 characters." }, 400);
  const url = ELEVENLABS_BASE + "/v1/text-to-speech/" + encodeURIComponent(voiceId) + "?output_format=mp3_44100_128";
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "xi-api-key": key,
        "content-type": "application/json",
        "accept": "audio/mpeg"
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_v4",
        language_code: "si",
        voice_settings: { stability: 0.48, similarity_boost: 0.78, style: 0.35, use_speaker_boost: true }
      })
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("ND ENGINE TTS failed:", response.status, detail.slice(0, 400));
      return movieJson({ error: response.status === 401 ? "ElevenLabs API key was rejected." : "ElevenLabs could not create this Sinhala dialogue. Check the selected voice and account access.", detail: detail.slice(0, 220) }, response.status);
    }
    return movieAudio(await response.arrayBuffer(), response.headers.get("content-type") || "audio/mpeg");
  } catch (error) {
    console.error("ND ENGINE TTS request failed:", String(error?.message || error).slice(0, 300));
    return movieJson({ error: "Could not generate the character's voice." }, 502);
  }
}

async function handleVideoClip(request, env) {
  if (!env.AI) return movieJson({ error: "Cloudflare Workers AI is not configured." }, 503);
  let body;
  try { body = await request.json(); } catch { return movieJson({ error: "Valid JSON is required." }, 400); }
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const seconds = Number(body.seconds);
  const aspectRatio = ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3"].includes(body.aspect_ratio) ? body.aspect_ratio : "16:9";
  const resolution = body.resolution === "480p" ? "480p" : "720p";
  const references = Array.isArray(body.reference_images) ? body.reference_images : [];
  if (!prompt || prompt.length > 2400) return movieJson({ error: "Enter a shot prompt of up to 2,400 characters." }, 400);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 15) return movieJson({ error: "Each generated shot must be between 1 and 15 seconds." }, 400);
  if (references.length > 10 || references.some(item => typeof item !== "string" || !item.startsWith("data:image/") || item.length > 5_500_000)) {
    return movieJson({ error: "Use up to 10 supported character reference images, each under 4 MB." }, 400);
  }
  try {
    const input = {
      prompt,
      duration: seconds,
      aspect_ratio: aspectRatio,
      resolution
    };
    if (references.length) input.reference_images = references.map(url => ({ url }));
    const result = await env.AI.run(VIDEO_MODEL, input);
    const videoUrl = result?.video || result?.result?.video || result?.result?.url || result?.url;
    if (typeof videoUrl !== "string" || !videoUrl.startsWith("https://")) {
      console.error("ND ENGINE video model returned an unexpected response.");
      return movieJson({ error: "The video model did not return a downloadable video URL.", state: result?.state || "unknown" }, 502);
    }
    return movieJson({ ok: true, video_url: videoUrl, model: VIDEO_MODEL, seconds, resolution });
  } catch (error) {
    console.error("ND ENGINE video generation failed:", String(error?.message || error).slice(0, 500));
    return movieJson({ error: "The video shot could not be generated. The video model may be unavailable or the account may not have generation credits." }, 502);
  }
}

async function handleLipSyncCreate(request, env) {
  const key = getElevenKey(env);
  if (!key) return movieJson({ error: "ElevenLabs is not connected. Add the ELEVENLABS_API_KEY secret to the nd-tools2 Worker." }, 503);
  let incoming;
  try { incoming = await request.formData(); } catch { return movieJson({ error: "Upload a video and a dialogue audio file." }, 400); }
  const videoUrl = incoming.get("video_url");
  const audioFile = incoming.get("audio_file");
  if (typeof videoUrl !== "string" || !allowedMediaUrl(videoUrl)) {
    return movieJson({ error: "The generated video URL is not from a supported secure media host." }, 400);
  }
  if (!(audioFile instanceof File) || !audioFile.type.startsWith("audio/") || audioFile.size < 1 || audioFile.size > MAX_AUDIO_BYTES) {
    return movieJson({ error: "Dialogue audio must be an audio file under 12 MB." }, 400);
  }
  try {
    const form = new FormData();
    form.append("video_url", videoUrl);
    form.append("audio_file", audioFile, audioFile.name || "dialogue.mp3");
    form.append("model_id", "eleven_lipsync_v1");
    form.append("reference", "ND ENGINE automated character dialogue");
    const response = await fetch(ELEVENLABS_BASE + "/v1/lipsync", {
      method: "POST",
      headers: { "xi-api-key": key },
      body: form
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("ND ENGINE lip sync create failed:", response.status, JSON.stringify(payload).slice(0, 400));
      return movieJson({ error: "ElevenLabs could not process the lip-sync shot.", detail: String(payload?.detail?.message || payload?.detail || response.status).slice(0, 250) }, response.status);
    }
    return movieJson({ ok: true, lipsync_id: payload.lipsync_id, status: payload.status });
  } catch (error) {
    console.error("ND ENGINE lip sync create failed:", String(error?.message || error).slice(0, 400));
    return movieJson({ error: "Could not send this shot for lip synchronization." }, 502);
  }
}

async function handleLipSyncStatus(env, lipsyncId) {
  const key = getElevenKey(env);
  if (!key) return movieJson({ error: "ElevenLabs is not connected." }, 503);
  if (!/^lipsync_[a-zA-Z0-9]+$/.test(lipsyncId)) return movieJson({ error: "Invalid lip-sync job ID." }, 400);
  try {
    const response = await fetch(ELEVENLABS_BASE + "/v1/lipsync/" + encodeURIComponent(lipsyncId), {
      headers: { "xi-api-key": key, "accept": "application/json" }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return movieJson({ error: "Could not read lip-sync job status.", detail: String(payload?.detail?.message || payload?.detail || response.status).slice(0, 200) }, response.status);
    return movieJson({
      ok: true,
      lipsync_id: payload.lipsync_id,
      status: payload.status,
      synced_video_url: payload?.outputs?.synced_video || null,
      error: payload?.error?.message || null
    });
  } catch (error) {
    console.error("ND ENGINE lip sync status failed:", String(error?.message || error).slice(0, 300));
    return movieJson({ error: "Could not check the lip-sync job." }, 502);
  }
}

async function handleMediaProxy(url) {
  const remoteUrl = allowedMediaUrl(url.searchParams.get("url") || "");
  if (!remoteUrl) return movieJson({ error: "This media download URL is not supported." }, 400);
  try {
    const response = await fetch(remoteUrl.toString());
    if (!response.ok) return movieJson({ error: "The generated media is no longer available." }, 502);
    const type = response.headers.get("content-type") || "application/octet-stream";
    const length = Number(response.headers.get("content-length") || 0);
    if (length > 350 * 1024 * 1024) return movieJson({ error: "The generated media file is too large." }, 413);
    return new Response(response.body, {
      status: 200,
      headers: {
        "content-type": type,
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, OPTIONS",
        "cache-control": "no-store"
      }
    });
  } catch (error) {
    console.error("ND ENGINE media proxy failed:", String(error?.message || error).slice(0, 300));
    return movieJson({ error: "Could not download this generated media file." }, 502);
  }
}

export async function handleMovieStudioRequest(request, env, route, url) {
  const access = getMovieEngineAccess(env);
  const enabled = access.engineEnabled && access.guestEnabled;

  if (route === "/api/movie/status" && request.method === "GET") {
    return movieJson({
      ok: true,
      service: "ND ENGINE Movie Studio",
      screenplay_ai: Boolean(env.AI),
      video_generation_model: VIDEO_MODEL,
      elevenlabs_configured: Boolean(getElevenKey(env)),
      login_required: false,
      guest_access: enabled,
      guest_access_enabled: access.guestEnabled,
      enabled,
      routes: ["/api/movie/enhance-prompt", "/api/movie/plan", "/api/movie/character-image", "/api/movie/voices", "/api/movie/tts", "/api/movie/clip", "/api/movie/lipsync"]
    });
  }

  if (!route.startsWith("/api/movie/")) return null;
  if (route === "/api/movie/account-id") {
    return movieJson({ error: "ND ENGINE no longer uses account login or account IDs." }, 410);
  }

  if (!enabled) {
    return movieJson({
      error: "ND ENGINE guest mode is not enabled. The Worker owner must set ND_ENGINE_ENABLED=true and ND_ENGINE_GUEST_ENABLED=true."
    }, 503);
  }

  const origin = request.headers.get("origin") || "";
  if (!origin || !getMovieAllowedOrigins(env).includes(origin)) {
    return movieJson({ error: "This website is not allowed to use the ND ENGINE guest service." }, 403);
  }

  const clientIp = request.headers.get("cf-connecting-ip") || "";
  if (!clientIp) {
    return movieJson({ error: "ND ENGINE could not identify this request for guest usage limits." }, 403);
  }
  const rateLimitResponse = checkGuestRateLimit(clientIp, route);
  if (rateLimitResponse) return rateLimitResponse;

  if (route === "/api/movie/enhance-prompt" && request.method === "POST") return handleEnhancePrompt(request, env);
  if (route === "/api/movie/plan" && request.method === "POST") return handlePlan(request, env);
  if (route === "/api/movie/character-image" && request.method === "POST") return handleCharacterImage(request, env);
  if (route === "/api/movie/voices" && request.method === "GET") return handleVoices(env);
  if (route === "/api/movie/tts" && request.method === "POST") return handleTts(request, env);
  if (route === "/api/movie/clip" && request.method === "POST") return handleVideoClip(request, env);
  if (route === "/api/movie/lipsync" && request.method === "POST") return handleLipSyncCreate(request, env);
  if (route.startsWith("/api/movie/lipsync/") && request.method === "GET") {
    return handleLipSyncStatus(env, decodeURIComponent(route.slice("/api/movie/lipsync/".length)));
  }
  if (route === "/api/movie/media" && request.method === "GET") return handleMediaProxy(url);
  return null;
}
