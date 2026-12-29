const ALLOWED_ORIGINS = new Set(["https://auraecho360-del.github.io", "https://nd-tools.vercel.app"]);
const MEDIA_EXTENSIONS = new Set(["mp4","webm","mov","m4v","mp3","m4a","aac","wav","ogg"]);
const SUPABASE_URL = "https://uphuqwvhnocdjgadwuxt.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_mbiE6GAxAPqosTHeqn5Fhw_Xlkh0K2y";
let firebaseTokenCache = { token: "", expiresAt: 0 };

function base64url(value) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function pemBytes(pem) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(body);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
async function getFirebaseAccessToken(account) {
  if (firebaseTokenCache.token && firebaseTokenCache.expiresAt > Date.now() + 60000) return firebaseTokenCache.token;
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({alg:"RS256",typ:"JWT"}));
  const claim = base64url(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  }));
  const unsigned = header + "." + claim;
  const key = await crypto.subtle.importKey("pkcs8", pemBytes(account.private_key), {
    name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"
  }, false, ["sign"]);
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + base64url(signature);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method:"POST",
    headers:{"content-type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({
      grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const data = await response.json();
  if (!response.ok || !data.access_token) throw new Error("Firebase OAuth token request failed.");
  firebaseTokenCache = {token:data.access_token, expiresAt:Date.now() + Number(data.expires_in || 3600) * 1000};
  return data.access_token;
}
async function sendFcm(account, token, platform, notification, data) {
  const accessToken = await getFirebaseAccessToken(account);
  const message = { token, data };
  if (platform === "web") {
    message.webpush = {
      headers: { Urgency: "high", TTL: "45" },
      notification: { title: notification.title, body: notification.body, icon: "/nd-tools/nd-tools-favicon-512.png", badge: "/nd-tools/favicon.ico", tag: "nd-call-" + (data.conversation_id || "alert"), requireInteraction: data.type === "call", renotify: true, silent: false, vibrate: data.type === "call" ? [500,250,500,250,900] : [180,100,180] },
      fcm_options: { link: "https://auraecho360-del.github.io/nd-tools/nd-call.html?incoming=1&conversation=" + encodeURIComponent(data.conversation_id || "") }
    };
  } else {
    message.notification = notification;
    message.android = {
      priority:"HIGH", ttl:"45s",
      notification:{channel_id:data.type === "call" ? "nd_call_calls" : "nd_call_messages", sound:"default", priority:data.type === "call" ? "PRIORITY_MAX" : "PRIORITY_HIGH", visibility:"PUBLIC", tag:"nd-call-" + (data.conversation_id || data.type), default_vibrate_timings:true}
    };
  }
  const response = await fetch("https://fcm.googleapis.com/v1/projects/" + encodeURIComponent(account.project_id) + "/messages:send", {
    method:"POST",
    headers:{authorization:"Bearer " + accessToken, "content-type":"application/json"},
    body:JSON.stringify({ message })
  });
  if (!response.ok) {
    const detail = await response.text();
    console.error("FCM delivery failed:", response.status, detail.slice(0, 500));
  }
  return response.ok;
}
async function handleNdCallPush(request, env) {
  const authorization = request.headers.get("Authorization") || "";
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!accessToken) return json({error:"Sign in is required."}, 401);
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return json({error:"ND CALL push server is not configured yet."}, 503);
  }
  let body;
  try { body = await request.json(); } catch { return json({error:"Send valid JSON."}, 400); }
  const type = body.type === "call" ? "call" : body.type === "message" ? "message" : "";
  const conversationId = typeof body.conversation_id === "string" ? body.conversation_id : "";
  if (!type || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(conversationId)) {
    return json({error:"A valid event type and conversation ID are required."}, 400);
  }

  const authResponse = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers:{apikey:SUPABASE_PUBLISHABLE_KEY, authorization:"Bearer " + accessToken}
  });
  if (!authResponse.ok) return json({error:"Your sign-in session is invalid or expired."}, 401);
  const sender = await authResponse.json();
  const serviceHeaders = {
    apikey:env.SUPABASE_SERVICE_ROLE_KEY,
    authorization:"Bearer " + env.SUPABASE_SERVICE_ROLE_KEY
  };
  const membersResponse = await fetch(
    SUPABASE_URL + "/rest/v1/nd_conversation_members?select=user_id&conversation_id=eq." + encodeURIComponent(conversationId),
    {headers:serviceHeaders}
  );
  if (!membersResponse.ok) return json({error:"Could not verify this conversation."}, 502);
  const members = await membersResponse.json();
  if (!Array.isArray(members) || !members.some(member => member.user_id === sender.id)) {
    return json({error:"You are not a member of this conversation."}, 403);
  }
  const recipientIds = members.map(member => member.user_id).filter(id => id !== sender.id);
  if (!recipientIds.length) return json({ok:true,sent:0});
  const idList = "(" + recipientIds.join(",") + ")";
  const [tokensResponse, profileResponse] = await Promise.all([
    fetch(SUPABASE_URL + "/rest/v1/nd_device_tokens?select=token,user_id,platform&user_id=in." + encodeURIComponent(idList), {headers:serviceHeaders}),
    fetch(SUPABASE_URL + "/rest/v1/nd_profiles?select=call_id,display_name&user_id=eq." + encodeURIComponent(sender.id), {headers:serviceHeaders})
  ]);
  if (!tokensResponse.ok) return json({error:"Could not load registered devices."}, 502);
  const tokens = await tokensResponse.json();
  const profileRows = profileResponse.ok ? await profileResponse.json() : [];
  const profile = profileRows[0] || {};
  let account;
  try { account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON); }
  catch { return json({error:"Firebase server credentials are not valid JSON."}, 503); }
  if (!account.project_id || !account.client_email || !account.private_key) {
    return json({error:"Firebase service account is missing required fields."}, 503);
  }
  const title = type === "call" ? "Incoming ND CALL" : "New ND CALL message";
  const displayName = String(profile.display_name || "Your contact").slice(0, 80);
  const notificationBody = type === "call"
    ? displayName + " is calling you. Open ND CALL to answer."
    : displayName + " sent you a message.";
  const pushData = {
    type,
    conversation_id:conversationId,
    caller_id:String(profile.call_id || ""),
    url:"/nd-tools/nd-call.html"
  };
  const results = await Promise.all((tokens || []).map(row => sendFcm(account, row.token, row.platform || "android", {
    title, body:notificationBody
  }, pushData)));
  return json({ok:true,sent:results.filter(Boolean).length,devices:tokens.length});
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "Authorization, Content-Type",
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


async function ndtoolsAuthenticate(request) {
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return { error: json({ error: "Sign in to your ND TOOLS account first." }, 401) };
  const response = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization: "Bearer " + token }
  });
  if (!response.ok) return { error: json({ error: "Your sign-in session is invalid or expired." }, 401) };
  return { user: await response.json() };
}
function ndtoolsServiceHeaders(env) {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase service role key is not configured on the ND TOOLS Worker.");
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY,
    "content-type": "application/json"
  };
}
async function ndtoolsRest(env, path, options = {}) {
  const response = await fetch(SUPABASE_URL + path, {
    ...options,
    headers: { ...ndtoolsServiceHeaders(env), ...(options.headers || {}) }
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = { message: raw.slice(0, 300) }; }
  if (!response.ok) {
    console.error("ND TOOLS Supabase request failed:", response.status, JSON.stringify(data).slice(0, 500));
    throw new Error("Account database request failed.");
  }
  return data;
}
async function handleNdToolsAccount(request, env, url) {
  const auth = await ndtoolsAuthenticate(request);
  if (auth.error) return auth.error;
  const user = auth.user;
  if (url.pathname === "/account/me" && request.method === "GET") {
    const rows = await ndtoolsRest(env, "/rest/v1/ndtools_profiles?select=credits,created_at&user_id=eq." + encodeURIComponent(user.id));
    const admins = await ndtoolsRest(env, "/rest/v1/ndtools_admins?select=user_id&user_id=eq." + encodeURIComponent(user.id));
    const settings = await ndtoolsRest(env, "/rest/v1/ndtools_settings?select=monthly_generation_limit,monthly_generation_count,usage_month&id=eq.true");
    const profile = rows && rows[0] ? rows[0] : { credits: 100, created_at: null };
    return json({ ok: true, user: { id: user.id, email: user.email }, profile, is_admin: !!(admins && admins.length), global_limit: settings && settings[0] || null });
  }
  if (url.pathname === "/account/history" && request.method === "GET") {
    const rows = await ndtoolsRest(env, "/rest/v1/ndtools_generation_history?select=id,prompt,model,credits_used,status,created_at,completed_at&user_id=eq." + encodeURIComponent(user.id) + "&order=created_at.desc&limit=50");
    return json({ ok: true, history: rows || [] });
  }
  if (url.pathname === "/account/admin/global-limit" && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }
    if (!Number.isInteger(body.monthly_limit) || body.monthly_limit < 0 || body.monthly_limit > 100000) {
      return json({ error: "Enter a monthly limit between 0 and 100000." }, 400);
    }
    const result = await ndtoolsRest(env, "/rest/v1/rpc/ndtools_admin_set_global_limit", {
      method: "POST",
      body: JSON.stringify({ p_admin_id: user.id, p_limit: body.monthly_limit })
    });
    return json(result);
  }
  if (url.pathname === "/account/admin/credits" && request.method === "POST") {
    let body;
    try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }
    if (typeof body.user_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.user_id) ||
        !Number.isInteger(body.delta) || body.delta === 0 || Math.abs(body.delta) > 10000) {
      return json({ error: "Enter a valid user ID and a credit change between -10000 and 10000." }, 400);
    }
    const result = await ndtoolsRest(env, "/rest/v1/rpc/ndtools_admin_adjust_credits", {
      method: "POST",
      body: JSON.stringify({ p_admin_id: user.id, p_user_id: body.user_id, p_delta: body.delta, p_reason: String(body.reason || "Admin adjustment").slice(0, 200) })
    });
    return json(result);
  }
  return json({ error: "Account endpoint not found." }, 404);
}


async function handleVpnCheck(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const validV4 = /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip);
  const validV6 = ip.length <= 45 && ip.includes(":") && /^[0-9a-f:.]+$/i.test(ip);
  if (!validV4 && !validV6) return json({ ok: false, error: "Could not identify the visitor IP." }, 503);

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const cacheId = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  const cacheKey = new Request("https://nd-vpn-cache.invalid/" + cacheId);
  try {
    const cached = await caches.default.match(cacheKey);
    if (cached) return cached;
  } catch (_) {}

  const apiUrl = new URL("https://proxycheck.io/v2/" + encodeURIComponent(ip));
  apiUrl.searchParams.set("vpn", "1");
  apiUrl.searchParams.set("asn", "1");
  apiUrl.searchParams.set("tag", "0");
  if (env.PROXYCHECK_API_KEY) apiUrl.searchParams.set("key", env.PROXYCHECK_API_KEY);

  let upstream;
  try {
    upstream = await fetch(apiUrl.toString(), {
      headers: { "Accept": "application/json" },
      signal: AbortSignal.timeout(8000)
    });
  } catch (error) {
    console.error("ND VPN provider request failed:", error);
    return json({ ok: false, error: "VPN verification is temporarily unavailable." }, 503);
  }
  if (!upstream.ok) {
    console.error("ND VPN provider returned:", upstream.status);
    return json({ ok: false, error: "VPN verification provider is temporarily unavailable." }, 503);
  }

  let payload;
  try { payload = await upstream.json(); }
  catch { return json({ ok: false, error: "VPN verification returned an invalid response." }, 502); }

  if (!["ok", "warning"].includes(String(payload.status || "").toLowerCase())) {
    console.error("ND VPN provider status:", String(payload.status || "unknown"));
    return json({ ok: false, error: "VPN verification could not complete." }, 503);
  }

  const record = payload[ip] || Object.entries(payload).find(([key]) =>
    !["status", "node", "query time"].includes(key.toLowerCase())
  )?.[1];
  if (!record || typeof record !== "object") {
    return json({ ok: false, error: "VPN verification returned no IP result." }, 502);
  }

  const proxyDetected = String(record.proxy || "").toLowerCase() === "yes";
  const type = String(record.type || "").toUpperCase();
  const vpnDetected = type.includes("VPN");
  const torDetected = type.includes("TOR");
  const detected = proxyDetected || vpnDetected || torDetected;
  const types = [];
  if (vpnDetected) types.push("VPN");
  if (torDetected) types.push("Tor");
  if (proxyDetected && !vpnDetected && !torDetected) types.push("Proxy");
  const country = String(record.isocode || request.headers.get("CF-IPCountry") || request.cf?.country || "").toUpperCase();

  const response = new Response(JSON.stringify({
    ok: true,
    detected,
    types,
    country: country && country !== "XX" ? country : null
  }), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": "public, max-age=600"
    }
  });
  try { await caches.default.put(cacheKey, response.clone()); } catch (_) {}
  return response;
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
          "access-control-allow-headers": "Authorization, Content-Type",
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

    if (url.pathname === "/nd-call/push" && request.method === "POST") {
      try { return await handleNdCallPush(request, env); }
      catch (error) {
        console.error("ND CALL push error:", error);
        return json({error:"ND CALL notification service is temporarily unavailable."}, 502);
      }
    }

    if (url.pathname === "/security/vpn-check" && request.method === "GET") {
      return handleVpnCheck(request, env);
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "ND TOOLS Worker", video_secret_configured: Boolean(env.POLLINATIONS_API_KEY), features: ["direct-media-validation", "ai-image-generation", "free-only-ai-video"] });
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

    if (url.pathname.startsWith("/account/") && (request.method === "GET" || request.method === "POST")) {
      try { return await handleNdToolsAccount(request, env, url); }
      catch (error) {
        console.error("ND TOOLS account error:", error);
        return json({ error: error.message || "Account service is temporarily unavailable." }, 503);
      }
    }

    if (url.pathname === "/generate" && request.method === "POST") {
      if (!env.AI) return json({ error: "AI image generation is not enabled on this Worker yet. Enable the Workers AI binding and redeploy." }, 503);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Send valid JSON." }, 400); }
      if (typeof body.prompt !== "string") return json({ error: "Please enter an image description." }, 400);
      const prompt = body.prompt.trim();
      if (!prompt || prompt.length > 1200) return json({ error: "Your description must be between 1 and 1,200 characters." }, 400);

      const auth = await ndtoolsAuthenticate(request);
      if (auth.error) return auth.error;
      const user = auth.user;
      const model = "FLUX.1 Schnell";
      const cost = 10;
      let started;
      try {
        started = await ndtoolsRest(env, "/rest/v1/rpc/ndtools_start_generation", {
          method: "POST",
          body: JSON.stringify({ p_user_id: user.id, p_prompt: prompt, p_model: model, p_cost: cost })
        });
      } catch (error) {
        console.error("Could not reserve ND TOOLS credits:", error);
        return json({ error: "Personal credits are not ready yet. Please contact ND TOOLS support." }, 503);
      }
      if (!started || !started.ok) return json({ error: started && started.error || "Could not reserve credits." }, 429);
      try {
        const result = await env.AI.run("@cf/black-forest-labs/flux-1-schnell", { prompt, steps: 4 });
        if (!result || typeof result.image !== "string" || !result.image) throw new Error("The AI model returned no image.");
        await ndtoolsRest(env, "/rest/v1/rpc/ndtools_finish_generation", {
          method: "POST",
          body: JSON.stringify({ p_history_id: started.history_id, p_user_id: user.id, p_success: true })
        });
        return json({
          success: true,
          ok: true,
          image: "data:image/jpeg;base64," + result.image,
          model,
          credits_remaining: started.credits
        });
      } catch (error) {
        console.error("AI image generation failed:", error);
        try {
          await ndtoolsRest(env, "/rest/v1/rpc/ndtools_finish_generation", {
            method: "POST",
            body: JSON.stringify({ p_history_id: started.history_id, p_user_id: user.id, p_success: false })
          });
        } catch (refundError) {
          console.error("Credit refund failed:", refundError);
        }
        return json({ error: "The picture could not be generated. Your reserved credits have been refunded where the database is available." }, 502);
      }
    }

    // Safe diagnostic: lists only model metadata. It never starts a generation or returns credentials.
    if (url.pathname === "/video/models/check" && request.method === "GET") {
      const apiKey = env.POLLINATIONS_API_KEY;
      if (!apiKey) return json({ ok: false, configured: false, error: "Pollinations API key is not configured." }, 503);

      const headers = {
        "Accept": "application/json",
        "Authorization": "Bearer " + apiKey
      };
      try {
        const [freeResponse, allResponse] = await Promise.all([
          fetch("https://gen.pollinations.ai/video/models?free=true&reliability=all&limit=500", { headers }),
          fetch("https://gen.pollinations.ai/video/models?reliability=all&limit=500", { headers })
        ]);
        if (!freeResponse.ok || !allResponse.ok) {
          const failed = !freeResponse.ok ? freeResponse : allResponse;
          const status = failed.status;
          const message = status === 401 ? "Pollinations rejected the API key."
            : status === 403 ? "The API key does not have permission to view this catalog."
            : status === 429 ? "Pollinations catalog rate limit reached. Try again later."
            : "Pollinations model catalog is temporarily unavailable.";
          return json({ ok: false, configured: true, catalog_status: status, error: message }, 502);
        }

        const [freeCatalog, allCatalog] = await Promise.all([
          freeResponse.json(),
          allResponse.json()
        ]);
        const asArray = value => Array.isArray(value) ? value
          : Array.isArray(value?.data) ? value.data
          : Array.isArray(value?.models) ? value.models : [];
        const freeModels = asArray(freeCatalog);
        const allModels = asArray(allCatalog);
        const safeModel = item => ({
          id: typeof item?.id === "string" ? item.id : null,
          name: typeof item?.name === "string" ? item.name : null,
          title: typeof item?.title === "string" ? item.title : null,
          paid_only: item?.paid_only === true,
          pricing: item?.pricing && typeof item.pricing === "object"
            ? Object.fromEntries(Object.entries(item.pricing).filter(([key, value]) =>
                typeof key === "string" && (typeof value === "number" || typeof value === "string")
              ).slice(0, 20))
            : null,
          health: item?.health && typeof item.health === "object"
            ? {
                status: typeof item.health.status === "string" ? item.health.status : null,
                success_rate: typeof item.health.success_rate === "number" ? item.health.success_rate : null
              }
            : null
        });
        return json({
          ok: true,
          configured: true,
          free_catalog_status: freeResponse.status,
          all_catalog_status: allResponse.status,
          accessible_video_model_count: allModels.length,
          zero_price_video_model_count: freeModels.length,
          free_models: freeModels.slice(0, 30).map(safeModel),
          generation_started: false,
          note: "This diagnostic only reads model catalogs. It does not generate a video or spend credits."
        });
      } catch (error) {
        console.error("Pollinations video model diagnostic failed:", error);
        return json({ ok: false, configured: true, error: "Could not read the Pollinations model catalogs.", generation_started: false }, 502);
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

      // Only select a zero-price video model. Never silently fall back to a paid model.
      let freeModels;
      try {
        const catalogResponse = await fetch("https://gen.pollinations.ai/video/models?free=true&reliability=all&limit=500", {
          headers: {
            "Accept": "application/json",
            "Authorization": "Bearer " + apiKey
          }
        });
        if (!catalogResponse.ok) {
          console.error("Pollinations free video model catalog failed:", catalogResponse.status);
          return json({ error: "Could not check currently available free video models. No generation was started." }, 503);
        }
        const catalog = await catalogResponse.json();
        freeModels = Array.isArray(catalog) ? catalog : (Array.isArray(catalog.data) ? catalog.data : (Array.isArray(catalog.models) ? catalog.models : []));
      } catch (error) {
        console.error("Pollinations free video model catalog request failed:", error);
        return json({ error: "Could not check currently available free video models. No generation was started." }, 503);
      }

      // The authenticated /video/models?free=true endpoint already filters
      // to video models this API key can access at zero generation price.
      const model = freeModels.find(item => {
        const modelName = item && (typeof item.name === "string" ? item.name : item.id);
        return item &&
          typeof modelName === "string" &&
          modelName.length > 0 &&
          item.paid_only !== true &&
          (!item.health || item.health.status !== "down");
      });
      if (!model) {
        return json({
          error: "No zero-price video model is currently available on Pollinations. No paid model was used and no generation was started.",
          free_video_model_available: false
        }, 503);
      }

      const requestedSeconds = Number(body.seconds);
      const allowedDurations = Array.isArray(model.allowed_durations) ? model.allowed_durations.map(Number) : [];
      const seconds = allowedDurations.includes(requestedSeconds) ? requestedSeconds
        : allowedDurations.includes(4) ? 4
        : allowedDurations.length ? allowedDurations[0]
        : [4, 6, 8].includes(requestedSeconds) ? requestedSeconds : 4;
      const aspectRatio = body.aspect_ratio === "9:16" ? "9:16" : "16:9";
      const modelId = typeof model.name === "string" && model.name ? model.name : model.id;
      const endpoint = "https://gen.pollinations.ai/video/" + encodeURIComponent(body.prompt.trim())
        + "?model=" + encodeURIComponent(modelId) + "&duration=" + seconds + "&aspectRatio=" + encodeURIComponent(aspectRatio);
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
          return json({ ok: true, video_id: String(videoId), model: modelId, pricing: "zero-price model" });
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
            : upstream.status === 403 ? "The Pollinations key does not have permission for this model."
            : upstream.status === 402 ? "Pollinations requires a positive eligible balance for free-model access. No paid model was selected."
            : upstream.status === 429 ? "Pollinations free-model rate limit reached. Please wait before trying again."
            : providerMessage ? "Pollinations error (" + upstream.status + "): " + providerMessage
            : "Pollinations could not generate this video (HTTP " + upstream.status + ").";
          console.error("Pollinations free video request failed:", upstream.status, details.slice(0, 500));
          return json({ error: message, provider_status: upstream.status, model: modelId }, upstream.status);
        }
        if (contentType.includes("video/")) {
          const bytes = new Uint8Array(await upstream.arrayBuffer());
          if (bytes.byteLength > 20 * 1024 * 1024) return json({ error: "The generated video is too large to return." }, 413);
          let binary = "";
          for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          return json({ ok: true, video_data: "data:video/mp4;base64," + btoa(binary), model: modelId, pricing: "zero-price model" });
        }
        const data = await upstream.json().catch(() => ({}));
        const videoId = data.id || data.job_id;
        if (videoId) return json({ ok: true, video_id: String(videoId), model: modelId, pricing: "zero-price model" });
        return json({ error: "Pollinations returned an unexpected video response." }, 502);
      } catch (error) {
        console.error("Pollinations free video request failed:", error);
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