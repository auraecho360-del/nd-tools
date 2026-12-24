const MODEL = "@cf/black-forest-labs/flux-1-schnell";
const ALLOWED_ORIGIN = "https://auraecho360-del.github.io";

function json(data, status = 200, origin = ALLOWED_ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const corsOrigin = origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : ALLOWED_ORIGIN;
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      if (origin && origin !== ALLOWED_ORIGIN) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": corsOrigin,
          "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }

    if (origin && origin !== ALLOWED_ORIGIN) {
      return json({ ok: false, error: "This website is not allowed to use the image service." }, 403);
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "ND TOOLS AI Picture Maker", status: "online" });
    }

    if (url.pathname !== "/generate") {
      return json({ ok: false, error: "Endpoint not found." }, 404);
    }

    if (request.method !== "POST") {
      return json({ ok: false, error: "Use POST to generate an image." }, 405);
    }

    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 10000) {
      return json({ ok: false, error: "The request is too large." }, 413);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: "Please send a valid picture description." }, 400);
    }

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt) {
      return json({ ok: false, error: "Please enter a picture description." }, 400);
    }
    if (prompt.length > 1200) {
      return json({ ok: false, error: "Please keep the description under 1,200 characters." }, 400);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    try {
      const rate = await env.IMAGE_RATE_LIMITER.limit({ key: ip });
      if (!rate.success) {
        return json({ ok: false, error: "Too many image requests. Please wait about one minute and try again." }, 429);
      }
    } catch (error) {
      console.error("Rate limiter unavailable:", error);
      return json({ ok: false, error: "The image service is temporarily unavailable. Please try again later." }, 503);
    }

    try {
      const result = await env.AI.run(MODEL, {
        prompt,
        width: 1024,
        height: 1024
      });

      if (!result || typeof result.image !== "string" || !result.image) {
        console.error("Workers AI returned an unexpected image response.");
        return json({ ok: false, error: "The image service did not return a picture. Please try again." }, 502);
      }

      return json({
        ok: true,
        image: "data:image/jpeg;charset=utf-8;base64," + result.image,
        mimeType: "image/jpeg"
      });
    } catch (error) {
      console.error("Image generation failed:", error?.message || "Unknown error");
      return json({ ok: false, error: "Image generation failed or the AI usage limit was reached. Please try again later." }, 502);
    }
  }
};
