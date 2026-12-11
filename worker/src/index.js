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
  async fetch(request) {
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
      return json({ ok: true, service: "ND TOOLS Media Worker", mode: "platform-detection-and-direct-media-validation" });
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