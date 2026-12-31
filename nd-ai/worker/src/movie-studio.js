const ELEVENLABS_BASE = "https://api.elevenlabs.io";
const VIDEO_MODEL_DISABLED = true;
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const ND_AUTH_SUPABASE_URL = "https://fajcgayhnbjdmvgohdsw.supabase.co";
const ND_AUTH_SUPABASE_ANON_KEY = "sb_publishable_8lpxj-IpHiGB9jW30pQnxQ_ptWXFTn4";

async function authorizeMovieRequest(request) {
  const authorization = request.headers.get("authorization") || "";
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return { ok: false, status: 401, error: "Sign in to your ND AI account before using ND ENGINE." };
  const token = match[1].trim();
  if (!token || token.length > 8192) return { ok: false, status: 401, error: "Your ND AI sign-in session is invalid. Please sign in again." };
  try {
    const response = await fetch(ND_AUTH_SUPABASE_URL + "/auth/v1/user", {
      headers: {
        apikey: ND_AUTH_SUPABASE_ANON_KEY,
        authorization: "Bearer " + token,
        accept: "application/json"
      }
    });
    if (!response.ok) return { ok: false, status: 401, error: "Your ND AI sign-in session expired. Please sign in again." };
    const user = await response.json().catch(() => null);
    if (!user?.id) return { ok: false, status: 401, error: "Could not verify your ND AI account. Please sign in again." };
    return { ok: true, user_id: String(user.id) };
  } catch (error) {
    console.error("ND ENGINE auth verification failed:", String(error?.message || error).slice(0, 300));
    return { ok: false, status: 503, error: "ND AI account verification is temporarily unavailable." };
  }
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

function getMovieEngineAccess(env) {
  const enabled = String(env.ND_ENGINE_ENABLED || "").trim().toLowerCase() === "true";
  const allowedUserIds = typeof env.ND_ENGINE_ALLOWED_USER_IDS === "string"
    ? env.ND_ENGINE_ALLOWED_USER_IDS.split(",").map(value => value.trim()).filter(Boolean)
    : [];
  return { enabled, allowedUserIds };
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
    "Create a character bible with stable IDs and names. Use IDs exactly char-1, char-2, char-3 and so on in character-list order. Write appearance and reference_prompt as detailed English image-generation descriptions covering face, hair, body proportions, clothing, signature colors and unique accessories. Write voice_description in Sinhala. Keep every character clearly distinguishable.",
    "Create a list of shots in strict chronological order. Each shot must be 5 to 15 seconds so the existing ND ENGINE can run each shot as a timed animation scene. For a 10-minute movie create 40 to 60 shots; for shorter movies create enough shots to cover the requested full runtime.",
    "Do NOT reduce the user's requested acting to a small fixed list of motion names. Understand the meaning of each scene and describe exactly what the character should physically do. For every shot return a performance object with: primary_action (clear natural-language description of the complete action, not a label), preparation (how the character anticipates the action), action_beats (an ordered array of 2 to 5 timed beats, each with offset_seconds, action, body_pose, gesture, and intensity from 0 to 1), body_language (posture, weight shift, arm/hand/leg/head behavior), facial_acting (specific brows, eyes, mouth and emotion), gaze_target (who or what the character looks at), movement_path (start_position, end_position, facing_direction and travel_style), interaction (how this character reacts to or physically interacts with named scene partners or props), and recovery (how the action settles into the next moment). Use expressive, clearly fictional cinematic choreography. For fantasy action, describe non-instructional visual beats such as a character gathering glowing energy, making a dramatic evasive movement, creating a magical shield, and producing a stylized light impact. Do not provide realistic fighting techniques, weapon handling instructions, or tactical detail. Never invent contact or actions that contradict the story. Also return engine_motion as a BEST-EFFORT compatibility hint from idle, walk, wave, dance, run, jump, attack, fly, cast, hit, or use custom when none fits; and engine_expression as a best-effort hint. The performance description is the authoritative instruction; the hints are not the limit of what ND AI should understand. Do not output executable JavaScript.",
    "For every shot return stage_blocking with actors: an array of entries for each visible character containing character_id, screen_position (normalized x from -1 left to +1 right, depth from -1 foreground to +1 background), facing_target, gaze_target, body_pose and relationship_to_other_actors. Include clear spacing, eyelines and continuity; never place all actors at the same origin. Also return cinematic with lens_mm, depth_of_field, focus_character_id, camera_path (dolly, truck, pan, tilt, orbit or locked), composition and transition_seconds. Return camera_direction with shot_size, angle, movement, focus_target and transition; and atmosphere with lighting, environment, visual_effects and sound_cues. These must reflect the prompt and remain consistent across connected shots.",
    "Also return actor_performances for EVERY visible actor in stage_blocking. Each entry must contain character_id, primary_action, body_language, facial_acting, gaze_target and action_beats (2 to 5 timed beats with offset_seconds, action, body_pose, gesture and intensity). Give each actor an independent performance appropriate to their role; do not copy the lead actor performance to silent observers. For each dialogue shot, the speaker alone performs lip-sync dialogue while the other actors perform listening/reaction behavior without speaking. Keep each actor ID stable across the film.",
    "For dialogue shots, include exactly ONE speaking character in speaker_id and one short dialogue line in Sinhala. Other visible characters must remain silent in that shot. Split conversations into separate reverse-angle shots so speaker assignment and lip sync cannot become confused.",
    "For action or establishing shots with no spoken dialogue, set speaker_id and dialogue to null.",
    "For each shot create a detailed visual_prompt in English for a cinematic scene image and visual staging reference, not a generated video clip. Include the fixed appearance details of every visible character. Return scene_title and action in Sinhala, but keep visual_prompt and camera direction in English. Keep the active speaker front-facing, well lit, with an unobstructed mouth during dialogue shots. Prefer a single-character shot for each line of dialogue. Avoid quick cuts during dialogue.",
    "Never change a character's design, clothes, face, proportions or colors between shots. Reuse the exact same character IDs and descriptions.",
    "The total shot duration should closely match the requested duration. Use many connected shots, not a summary. Prefer 5-15 seconds per shot and enough shots to cover the full runtime.",
    "JSON schema: {movie_title:string,logline:string,visual_style:string,characters:[{id:string,name:string,appearance:string,reference_prompt:string,voice_description:string}],shots:[{id:string,scene_title:string,seconds:number,visual_prompt:string,camera:string,action:string,performance:{primary_action:string,preparation:string,action_beats:[{offset_seconds:number,action:string,body_pose:string,gesture:string,intensity:number}],body_language:string,facial_acting:string,gaze_target:string,movement_path:{start_position:string,end_position:string,facing_direction:string,travel_style:string},interaction:string,recovery:string},stage_blocking:{actors:[{character_id:string,screen_position:{x:number,depth:number},facing_target:string,gaze_target:string,body_pose:string,relationship_to_other_actors:string}]},actor_performances:[{character_id:string,primary_action:string,body_language:string,facial_acting:string,gaze_target:string,action_beats:[{offset_seconds:number,action:string,body_pose:string,gesture:string,intensity:number}]}],cinematic:{lens_mm:number,depth_of_field:string,focus_character_id:string|null,camera_path:string,composition:string,transition_seconds:number},camera_direction:{shot_size:string,angle:string,movement:string,focus_target:string,transition:string},atmosphere:{lighting:string,environment:string,visual_effects:string[],sound_cues:string[]},engine_motion:string,engine_expression:string,character_ids:string[],speaker_id:string|null,dialogue:string|null,emotion:string|null}]}",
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
        engine_motion: ["idle", "walk", "wave", "dance", "run", "jump", "attack", "fly", "cast", "hit", "custom"].includes(shot.engine_motion) ? shot.engine_motion : "custom",
        engine_expression: ["neutral", "happy", "sad", "angry", "surprised"].includes(shot.engine_expression) ? shot.engine_expression : "neutral",
        performance: {
          primary_action: String(shot.performance?.primary_action || shot.action || shot.visual_prompt || "Hold a natural attentive pose").slice(0, 700),
          preparation: String(shot.performance?.preparation || "").slice(0, 400),
          action_beats: (Array.isArray(shot.performance?.action_beats) ? shot.performance.action_beats : []).slice(0, 5).map((beat, beatIndex) => ({
            offset_seconds: Math.max(0, Math.min(seconds, Number(beat?.offset_seconds) || beatIndex * 1.5)),
            action: String(beat?.action || "").slice(0, 300),
            body_pose: String(beat?.body_pose || "").slice(0, 240),
            gesture: String(beat?.gesture || "").slice(0, 240),
            intensity: Math.max(0, Math.min(1, Number(beat?.intensity) || 0.5))
          })),
          body_language: String(shot.performance?.body_language || "").slice(0, 500),
          facial_acting: String(shot.performance?.facial_acting || "").slice(0, 400),
          gaze_target: String(shot.performance?.gaze_target || "").slice(0, 180),
          movement_path: {
            start_position: String(shot.performance?.movement_path?.start_position || "current position").slice(0, 120),
            end_position: String(shot.performance?.movement_path?.end_position || "hold position").slice(0, 120),
            facing_direction: String(shot.performance?.movement_path?.facing_direction || "toward camera").slice(0, 120),
            travel_style: String(shot.performance?.movement_path?.travel_style || "stationary").slice(0, 160)
          },
          interaction: String(shot.performance?.interaction || "").slice(0, 500),
          recovery: String(shot.performance?.recovery || "").slice(0, 300)
        },
        camera_direction: {
          shot_size: String(shot.camera_direction?.shot_size || "medium shot").slice(0, 80),
          angle: String(shot.camera_direction?.angle || "eye level").slice(0, 80),
          movement: String(shot.camera_direction?.movement || shot.camera || "gentle cinematic hold").slice(0, 180),
          focus_target: String(shot.camera_direction?.focus_target || "main character").slice(0, 120),
          transition: String(shot.camera_direction?.transition || "cut").slice(0, 80)
        },
        stage_blocking: {
          actors: (Array.isArray(shot.stage_blocking?.actors) ? shot.stage_blocking.actors : [])
            .filter(actor => actor && characterIdsSet.has(String(actor.character_id || "")) && characterIds.includes(String(actor.character_id || "")))
            .slice(0, 8)
            .map(actor => ({
              character_id: String(actor.character_id),
              screen_position: {
                x: Math.max(-1, Math.min(1, Number(actor.screen_position?.x) || 0)),
                depth: Math.max(-1, Math.min(1, Number(actor.screen_position?.depth) || 0))
              },
              facing_target: String(actor.facing_target || "toward scene partner or camera").slice(0, 120),
              gaze_target: String(actor.gaze_target || "scene partner").slice(0, 120),
              body_pose: String(actor.body_pose || "natural attentive standing pose").slice(0, 180),
              relationship_to_other_actors: String(actor.relationship_to_other_actors || "").slice(0, 180)
            }))
        },
        actor_performances: (Array.isArray(shot.actor_performances) ? shot.actor_performances : [])
          .filter(actor => actor && characterIdsSet.has(String(actor.character_id || "")) && characterIds.includes(String(actor.character_id || "")))
          .slice(0, 8)
          .map(actor => ({
            character_id: String(actor.character_id),
            primary_action: String(actor.primary_action || actor.body_language || "Hold a natural attentive pose").slice(0, 700),
            body_language: String(actor.body_language || "").slice(0, 500),
            facial_acting: String(actor.facial_acting || "").slice(0, 400),
            gaze_target: String(actor.gaze_target || "").slice(0, 180),
            action_beats: (Array.isArray(actor.action_beats) ? actor.action_beats : []).slice(0, 5).map((beat, beatIndex) => ({
              offset_seconds: Math.max(0, Math.min(seconds, Number(beat?.offset_seconds) || beatIndex * 1.5)),
              action: String(beat?.action || "").slice(0, 300),
              body_pose: String(beat?.body_pose || "").slice(0, 240),
              gesture: String(beat?.gesture || "").slice(0, 240),
              intensity: Math.max(0, Math.min(1, Number(beat?.intensity) || 0.5))
            }))
          })),
        cinematic: {
          lens_mm: Math.max(18, Math.min(135, Number(shot.cinematic?.lens_mm) || 50)),
          depth_of_field: String(shot.cinematic?.depth_of_field || "cinematic moderate depth").slice(0, 100),
          focus_character_id: characterIdsSet.has(String(shot.cinematic?.focus_character_id || "")) ? String(shot.cinematic.focus_character_id) : speakerId,
          camera_path: ["dolly", "truck", "pan", "tilt", "orbit", "locked"].includes(shot.cinematic?.camera_path) ? shot.cinematic.camera_path : "locked",
          composition: String(shot.cinematic?.composition || "balanced cinematic composition").slice(0, 180),
          transition_seconds: Math.max(0, Math.min(3, Number(shot.cinematic?.transition_seconds) || 0.5))
        },
        atmosphere: {
          lighting: String(shot.atmosphere?.lighting || "cinematic scene lighting").slice(0, 180),
          environment: String(shot.atmosphere?.environment || "match the established scene").slice(0, 180),
          visual_effects: (Array.isArray(shot.atmosphere?.visual_effects) ? shot.atmosphere.visual_effects : []).slice(0, 6).map(v => String(v).slice(0, 140)),
          sound_cues: (Array.isArray(shot.atmosphere?.sound_cues) ? shot.atmosphere.sound_cues : []).slice(0, 6).map(v => String(v).slice(0, 140))
        },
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
  const enabled = access.enabled && access.allowedUserIds.length > 0;

  if (route === "/api/movie/status" && request.method === "GET") {
    return movieJson({
      ok: true,
      service: "ND ENGINE Movie Studio",
      screenplay_ai: Boolean(env.AI),
      render_backend: "existing-nd-engine-threejs",
      hosted_video_generation: false,
      elevenlabs_configured: Boolean(getElevenKey(env)),
      login_required: true,
      enabled,
      routes: ["/api/movie/account-id", "/api/movie/plan", "/api/movie/character-image", "/api/movie/voices", "/api/movie/tts"]
    });
  }

  if (!route.startsWith("/api/movie/")) return null;
  const authorization = await authorizeMovieRequest(request);
  if (!authorization.ok) return movieJson({ error: authorization.error }, authorization.status);

  if (route === "/api/movie/account-id" && request.method === "GET") {
    return movieJson({
      ok: true,
      user_id: authorization.user_id,
      enabled,
      allowed: enabled && access.allowedUserIds.includes(authorization.user_id)
    });
  }

  if (!enabled) {
    return movieJson({ error: "ND ENGINE is safely locked. The account owner must enable it and add an approved ND AI account ID before generation." }, 503);
  }
  if (!access.allowedUserIds.includes(authorization.user_id)) {
    return movieJson({ error: "This ND AI account is not on the ND ENGINE allowlist. Ask the account owner to review access." }, 403);
  }

  if (route === "/api/movie/plan" && request.method === "POST") return handlePlan(request, env);
  if (route === "/api/movie/character-image" && request.method === "POST") return handleCharacterImage(request, env);
  if (route === "/api/movie/voices" && request.method === "GET") return handleVoices(env);
  if (route === "/api/movie/tts" && request.method === "POST") return handleTts(request, env);
  if (route === "/api/movie/clip") return movieJson({ error: "Hosted video clips are disabled. ND ENGINE renders movies with its existing local 3D runtime." }, 410);
  if (route === "/api/movie/lipsync" && request.method === "POST") return handleLipSyncCreate(request, env);
  if (route.startsWith("/api/movie/lipsync/") && request.method === "GET") {
    return handleLipSyncStatus(env, decodeURIComponent(route.slice("/api/movie/lipsync/".length)));
  }
  if (route === "/api/movie/media" && request.method === "GET") return handleMediaProxy(url);
  return null;
}
