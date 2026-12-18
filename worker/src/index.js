const ALLOWED_ORIGINS = new Set(["https://auraecho360-del.github.io", "https://nd-tools.vercel.app"]);
const MEDIA_EXTENSIONS = new Set(["mp4","webm","mov","m4v","mp3","m4a","aac","wav","ogg"]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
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
    if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: "Origin not allowed." }, 403);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "Content-Type",
          "access-control-max-age": "86400"
        }
      });
    }

    const url = new URL(request.url);

    if (url.pathname === "/turn-credentials" && request.method === "GET") {
      const meteredUsername = env.METERED_TURN_USERNAME;
      const meteredCredential = env.METERED_TURN_CREDENTIAL;
      if (meteredUsername && meteredCredential) {
        const iceServers = [
          { urls: "stun:stun.relay.metered.ca:80" },
          { urls: "turn:asia.relay.metered.ca:80", username: meteredUsername, credential: meteredCredential },
          { urls: "turn:asia.relay.metered.ca:80?transport=tcp", username: meteredUsername, credential: meteredCredential },
          { urls: "turn:asia.relay.metered.ca:443", username: meteredUsername, credential: meteredCredential },
          { urls: "turns:asia.relay.metered.ca:443?transport=tcp", username: meteredUsername, credential: meteredCredential }
        ];
        return json({ ok: true, iceServers });
      }

      const credentialsUrl = env.METERED_TURN_CREDENTIALS_URL;
      if (!credentialsUrl) {
        return json({ error: "ND CALL TURN relay is not configured yet." }, 503);
      }
      try {
        const upstream = await fetch(credentialsUrl, {
          method: "GET",
          headers: { "Accept": "application/json" },
          signal: AbortSignal.timeout(10000)
        });
        if (!upstream.ok) {
          console.error("TURN credentials provider error:", upstream.status);
          return json({ error: "TURN relay credentials are temporarily unavailable." }, 502);
        }
        const payload = await upstream.json();
        const iceServers = Array.isArray(payload) ? payload : payload.iceServers;
        if (!Array.isArray(iceServers) || !iceServers.some(server =>
          (Array.isArray(server.urls) ? server.urls : [server.urls]).some(value =>
            typeof value === "string" && value.startsWith("turn")
          )
        )) {
          return json({ error: "TURN provider returned invalid ICE server data." }, 502);
        }
        return json({ ok: true, iceServers });
      } catch (error) {
        console.error("TURN credentials request failed:", error);
        return json({ error: "Could not reach the TURN relay provider." }, 502);
      }
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "ND TOOLS Worker", features: ["direct-media-validation", "ai-image-generation"] });
    }

    if (url.pathname === "/topup/demo/order" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }

      const playerId = typeof body.player_id === "string" ? body.player_id.trim() : "";
      const packageName = typeof body.package === "string" ? body.package : "";
      const allowedPackages = ["Weekly Lite", "Weekly", "Monthly", "Diamonds Top-Up"];
      const allowedDiamonds = ["100 Diamonds", "310 Diamonds", "520 Diamonds", "1060 Diamonds"];

      if (!/^\d{5,20}$/.test(playerId)) {
        return json({ error: "Enter a valid numeric Player ID (5–20 digits)." }, 400);
      }
      if (!allowedPackages.includes(packageName)) {
        return json({ error: "Choose a valid demo package." }, 400);
      }
      if (packageName === "Diamonds Top-Up" && !allowedDiamonds.includes(body.diamond_amount)) {
        return json({ error: "Choose a valid demo Diamond amount." }, 400);
      }

      // Demo only: no payment, supplier call, persistence, or fulfilment occurs here.
      const reference = "ND-DEMO-" + crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
      return json({
        ok: true,
        demo: true,
        reference,
        package: packageName === "Diamonds Top-Up" ? body.diamond_amount : packageName,
        payment_status: "NOT_REQUESTED",
        fulfilment_status: "NOT_AVAILABLE",
        message: "Demo request received by ND TOOLS Worker. No payment was taken and no Diamonds were delivered."
      }, 201);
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
      const apiKey = env.POLLINATIONS_API_KEY;
      if (!apiKey) return json({ error: "Pollinations video is not configured. Add the Worker secret POLLINATIONS_API_KEY." }, 503);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Please send valid JSON." }, 400); }
      if (typeof body.prompt !== "string" || !body.prompt.trim() || body.prompt.length > 1000) {
        return json({ error: "Enter a video description of up to 1,000 characters." }, 400);
      }
      const requestedSeconds = Number(body.seconds);
      const seconds = [4, 6, 8].includes(requestedSeconds) ? requestedSeconds : 4;
      const aspectRatio = body.aspect_ratio === "9:16" ? "9:16" : "16:9";
      const endpoint = "https://gen.pollinations.ai/video/" + encodeURIComponent(body.prompt.trim())
        + "?model=google%2Fveo-3.1-fast&duration=" + seconds + "&aspectRatio=" + encodeURIComponent(aspectRatio) + "&audio=true";
      try {
        const upstream = await fetch(endpoint, {
          method: "GET",
          headers: { "Authorization": "Bearer " + apiKey, "Prefer": "respond-async" }
        });
        const contentType = upstream.headers.get("content-type") || "";
        if (upstream.status === 202) {
          const job = await upstream.json().catch(() => ({}));
          const videoId = job.id || job.job_id;
          if (!videoId) return json({ error: "Pollinations did not return a video job ID." }, 502);
          return json({ ok: true, video_id: String(videoId), model: "google/veo-3.1-fast" });
        }
        if (!upstream.ok) {
          const details = await upstream.text().catch(() => "");
          let providerMessage = "";
          try {
            const parsed = JSON.parse(details);
            const raw = parsed?.error?.message || parsed?.error || parsed?.message || parsed?.detail || "";
            providerMessage = typeof raw === "string" ? raw : JSON.stringify(raw);
          } catch {
            providerMessage = details;
          }
          providerMessage = String(providerMessage).slice(0, 240);
          const message = upstream.status === 401 ? "The Pollinations API key is invalid."
            : upstream.status === 403 ? "The Pollinations key does not have permission for this video model."
            : upstream.status === 402 ? "Pollinations reports that the available balance or payment authorization is insufficient."
            : upstream.status === 429 ? "Pollinations is busy. Please try again later."
            : providerMessage ? "Pollinations error (" + upstream.status + "): " + providerMessage
            : "Pollinations could not generate this video (HTTP " + upstream.status + ").";
          console.error("Pollinations video request failed:", upstream.status, details.slice(0, 500));
          return json({ error: message, provider_status: upstream.status }, upstream.status);
        }
        if (contentType.includes("video/")) {
          const bytes = new Uint8Array(await upstream.arrayBuffer());
          if (bytes.byteLength > 20 * 1024 * 1024) return json({ error: "The generated video is too large to return." }, 413);
          let binary = "";
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return json({ ok: true, video_data: "data:video/mp4;base64," + btoa(binary), model: "google/veo-3.1-fast" });
        }
        const data = await upstream.json().catch(() => ({}));
        const videoId = data.id || data.job_id;
        if (videoId) return json({ ok: true, video_id: String(videoId), model: "google/veo-3.1-fast" });
        return json({ error: "Pollinations returned an unexpected video response." }, 502);
      } catch (error) {
        console.error("Pollinations video request failed:", error);
        return json({ error: "Could not connect to Pollinations. Please try again." }, 502);
      }
    }

    if (url.pathname === "/video/status" && request.method === "GET") {
      const apiKey = env.POLLINATIONS_API_KEY;
      const videoId = url.searchParams.get("video_id");
      if (!apiKey) return json({ error: "Pollinations video is not configured." }, 503);
      if (!videoId || videoId.length > 200 || !/^[a-zA-Z0-9_-]+$/.test(videoId)) return json({ error: "A valid video job ID is required." }, 400);
      try {
        const upstream = await fetch("https://gen.pollinations.ai/v1/jobs/" + encodeURIComponent(videoId), {
          headers: { "Authorization": "Bearer " + apiKey }
        });
        const job = await upstream.json().catch(() => ({}));
        if (!upstream.ok) {
          const message = upstream.status === 401 ? "The Pollinations API key is invalid."
            : upstream.status === 404 ? "The video job was not found or has expired."
            : "Could not check Pollinations video status.";
          return json({ error: message, provider_status: upstream.status }, upstream.status);
        }
        const state = String(job.status || "processing").toLowerCase();
        const videoUrl = job.result_url || job.video_url || job.url || null;
        if (["succeeded", "success", "completed"].includes(state) && !videoUrl) {
          const resultResponse = await fetch("https://gen.pollinations.ai/v1/jobs/" + encodeURIComponent(videoId) + "/result", {
            headers: { "Authorization": "Bearer " + apiKey }
          });
          if (resultResponse.ok && (resultResponse.headers.get("content-type") || "").includes("video/")) {
            const bytes = new Uint8Array(await resultResponse.arrayBuffer());
            if (bytes.byteLength > 20 * 1024 * 1024) return json({ error: "The generated video is too large to return." }, 413);
            let binary = "";
            for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            return json({ ok: true, status: "completed", video_data: "data:video/mp4;base64," + btoa(binary) });
          }
        }
        return json({ ok: true, status: state, video_url: videoUrl });
      } catch (error) {
        console.error("Pollinations video status failed:", error);
        return json({ error: "Could not check video generation status." }, 502);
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