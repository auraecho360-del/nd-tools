const ALLOWED_ORIGIN = "https://auraecho360-del.github.io";
const MEDIA_EXTENSIONS = new Set(["mp4","webm","mov","m4v","mp3","m4a","aac","wav","ogg"]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": ALLOWED_ORIGIN,
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Content-Type",
      "cache-control": "no-store"
    }
  });
}

function detectPlatform(hostname) {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtube.com" || host === "youtu.be" ||
      host === "m.youtube.com" || host === "music.youtube.com" ||
      host === "youtube-nocookie.com") return "youtube";
  if (host === "tiktok.com" || host === "vm.tiktok.com" ||
      host === "vt.tiktok.com") return "tiktok";
  return null;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed." }, 403);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": ALLOWED_ORIGIN,
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "Content-Type",
          "access-control-max-age": "86400"
        }
      });
    }

    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "ND TOOLS Worker", features: ["direct-media-validation", "ai-image-generation"] });
    }

    if (url.pathname === "/generate" && request.method === "POST") {
      if (!env.AI) return json({ error: "AI image generation is not enabled on this Worker yet. Enable the Workers AI binding and redeploy." }, 503);

      let body;
      try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }

      if (typeof body.prompt !== "string") return json({ error: "Please enter an image description." }, 400);
      const prompt = body.prompt.trim();
      if (!prompt || prompt.length > 1200) {
        return json({ error: "Your description must be between 1 and 1,200 characters." }, 400);
      }

      try {
        const result = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", {
          prompt,
          steps: 4
        });

        if (!result || typeof result.image !== "string" || !result.image) {
          throw new Error("The AI model returned no image.");
        }

        return json({
          ok: true,
          image: "data:image/jpeg;base64," + result.image,
          model: "FLUX.1 Schnell"
        });
      } catch (error) {
        console.error("AI image generation failed:", error);
        return json({
          error: "The image could not be generated right now. Please try again later or check your Workers AI availability and daily allowance."
        }, 502);
      }
    }

    if (url.pathname === "/video/create" && request.method === "POST") {
      const apiKey = env.RUNWAYML_API_SECRET;
      if (!apiKey) return json({ error: "Runway API එක තවම සකසා නැහැ. Worker Secret RUNWAYML_API_SECRET එක එකතු කරන්න.\nRunway API is not configured. Add the Worker secret RUNWAYML_API_SECRET." }, 503);
      let body;
      try { body = await request.json(); } catch { return json({ error: "වලංගු JSON දත්ත යවන්න.\nPlease send valid JSON." }, 400); }
      if (typeof body.prompt !== "string") return json({ error: "වීඩියෝ විස්තරයක් ඇතුළත් කරන්න.\nPlease enter a video description." }, 400);
      const prompt = body.prompt.trim();
      if (!prompt || prompt.length > 1000) return json({ error: "වීඩියෝ විස්තරය අකුරු 1ත් 1,000ත් අතර විය යුතුයි.\nThe video prompt must be between 1 and 1,000 characters." }, 400);
      const seconds = [4, 5, 6, 8, 10, 12].includes(Number(body.seconds)) ? Number(body.seconds) : 5;
      const aspectRatio = body.aspect_ratio === "9:16" ? "720:1280" : "1280:720";
      try {
        const upstream = await fetch("https://api.dev.runwayml.com/v1/text_to_video", {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + apiKey,
            "Content-Type": "application/json",
            "X-Runway-Version": "2024-11-06"
          },
          body: JSON.stringify({
            model: "seedance2_5",
            promptText: prompt,
            ratio: aspectRatio,
            duration: seconds
          })
        });
        const responseText = await upstream.text();
        let result = {};
        try { result = responseText ? JSON.parse(responseText) : {}; } catch { result = {}; }
        if (!upstream.ok) {
          const providerError = result.error || {};
          const code = providerError.code || result.code || "";
          const requestId = providerError.request_id || result.request_id || upstream.headers.get("x-request-id") || "";
          let message = providerError.message || result.message || "Runway API request failed.";
          if (upstream.status === 401) message = "Runway API Key එක වලංගු නැහැ. Secret එක පරීක්ෂා කරන්න.\nThe Runway API key is invalid. Check the Worker secret.";
          else if (upstream.status === 402) message = "Runway ගිණුමේ ප්‍රමාණවත් ක්‍රෙඩිට් නැහැ.\nYour Runway account does not have enough credits.";
          else if (upstream.status === 403) message = "මෙම වීඩියෝ මාදිලියට ඔබගේ Runway ගිණුමට අවසර නැහැ.\nYour Runway account does not have access to this video model.";
          else if (upstream.status === 429) message = "Runway API ඉල්ලීම් සීමාවට ළඟා වී ඇත. මඳ වේලාවකින් නැවත උත්සාහ කරන්න.\nRunway API rate limit reached. Please retry after a short wait.";
          return json({ error: message, provider_status: upstream.status, provider_code: code || null, request_id: requestId || null }, upstream.status);
        }
        const taskId = result.id || result.task_id;
        if (!taskId) return json({ error: "Runway සේවාව Task ID එකක් ලබා දුන්නේ නැහැ.\nRunway did not return a task ID." }, 502);
        return json({ ok: true, video_id: taskId, model: "seedance2_5", estimated_cost: result.estimatedCost || null });
      } catch (error) {
        console.error("Runway video request failed:", error);
        return json({ error: "Runway සේවාවට සම්බන්ධ වීමට නොහැකි වුණා. පසුව නැවත උත්සාහ කරන්න.\nCould not connect to Runway. Please try again later." }, 502);
      }
    }

    if (url.pathname === "/video/status" && request.method === "GET") {
      const apiKey = env.RUNWAYML_API_SECRET;
      const videoId = url.searchParams.get("video_id");
      if (!apiKey) return json({ error: "Runway API එක තවම සකසා නැහැ.\nRunway API is not configured." }, 503);
      if (!videoId || videoId.length > 200 || !/^[a-zA-Z0-9_-]+$/.test(videoId)) return json({ error: "වලංගු Video Task ID එකක් අවශ්‍යයි.\nA valid video task ID is required." }, 400);
      try {
        const upstream = await fetch("https://api.dev.runwayml.com/v1/tasks/" + encodeURIComponent(videoId), {
          headers: {
            "Authorization": "Bearer " + apiKey,
            "X-Runway-Version": "2024-11-06"
          }
        });
        const result = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          const providerError = result.error || {};
          const message = upstream.status === 401
            ? "Runway API Key එක වලංගු නැහැ.\nThe Runway API key is invalid."
            : (providerError.message || result.message || "Could not check Runway video status.");
          return json({ error: message, provider_status: upstream.status, provider_code: providerError.code || null, request_id: providerError.request_id || null }, upstream.status);
        }
        const output = result.output;
        let videoUrl = result.video_url || output?.video_url || output?.url || null;
        if (!videoUrl && Array.isArray(output)) {
          const firstOutput = output.find(item => typeof item === "string" || item?.url || item?.uri);
          videoUrl = typeof firstOutput === "string" ? firstOutput : (firstOutput?.url || firstOutput?.uri || null);
        }
        return json({ ok: true, status: String(result.status || "PENDING").toLowerCase(), video_url: videoUrl });
      } catch (error) {
        console.error("Runway video status failed:", error);
        return json({ error: "වීඩියෝ තත්ත්වය පරීක්ෂා කළ නොහැක. නැවත උත්සාහ කරන්න.\nCould not check video status. Please try again." }, 502);
      }
    }

    if (url.pathname === "/validate" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }
      if (typeof body.url !== "string" || body.url.length > 4096) return json({ error: "A valid media URL is required." }, 400);

      let media;
      try { media = new URL(body.url); } catch { return json({ error: "Invalid URL." }, 400); }
      if (!["https:", "http:"].includes(media.protocol) || media.username || media.password) {
        return json({ error: "Only public HTTP or HTTPS URLs are accepted." }, 400);
      }

      const platform = detectPlatform(media.hostname);
      if (platform === "youtube") {
        return json({
          ok: true,
          supported: false,
          platform: "youtube",
          officialUrl: "https://studio.youtube.com/",
          message: "YouTube link detected. For videos you own, use YouTube Studio's official download options. Other videos may have downloading restricted by YouTube."
        });
      }
      if (platform === "tiktok") {
        return json({
          ok: true,
          supported: false,
          platform: "tiktok",
          officialUrl: "https://www.tiktok.com/",
          message: "TikTok link detected. Use TikTok's official Save video option when the creator allows downloads."
        });
      }

      const extension = media.pathname.split(".").pop().toLowerCase();
      if (!MEDIA_EXTENSIONS.has(extension)) {
        return json({
          ok: false,
          supported: false,
          platform: "other",
          message: "This is not a direct media-file URL. Use the source platform's official download or export option."
        }, 200);
      }

      return json({
        ok: true,
        supported: true,
        platform: "direct-media",
        mediaUrl: media.href,
        extension,
        message: "Direct media URL validated. The browser will open the original source; no conversion or quality change is performed."
      });
    }

    return json({ error: "Not found." }, 404);
  }
};