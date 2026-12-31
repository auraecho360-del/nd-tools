import { handleMovieStudioRequest } from "./movie-studio.js";

function json(data, status = 200) {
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

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "Content-Type, Authorization",
          "access-control-max-age": "86400"
        }
      });
    }

    const url = new URL(request.url);
    const route = (url.pathname.replace(/\\/+$/, "") || "/").toLowerCase();

    // Keep the shared backend endpoints required by ND ENGINE.
    const movieResponse = await handleMovieStudioRequest(request, env, route, url);
    if (movieResponse) return movieResponse;

    if ((route === "/" || route === "/health" || route === "/api/health") && request.method === "GET") {
      return json({ ok: true, service: "ND ENGINE API", routes: ["/api/movie/status", "/api/movie/plan", "/api/movie/character-image", "/api/movie/voices", "/api/movie/tts"] });
    }

    return json({ error: "Not found: " + request.method + " " + url.pathname }, 404);
  }
};
