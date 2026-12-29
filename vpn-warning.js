(() => {
  "use strict";

  const CHECK_URL = "https://nd-tools.auraecho360.workers.dev/security/vpn-check";
  const POLL_MS = 5000;
  let overlay = null;
  let checking = false;
  let pollTimer = null;

  const style = document.createElement("style");
  style.textContent = [
    "#nd-vpn-warning{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:20px;background:rgba(3,7,18,.96);backdrop-filter:blur(14px);font:15px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;color:#f7f9ff}",
    "#nd-vpn-warning[hidden]{display:none}",
    "#nd-vpn-warning .nd-vpn-card{width:min(520px,100%);padding:28px;border:1px solid rgba(255,190,75,.55);border-radius:22px;background:linear-gradient(145deg,#141d31,#0b1020);box-shadow:0 24px 90px #0009;text-align:center}",
    "#nd-vpn-warning .nd-vpn-icon{width:62px;height:62px;margin:0 auto 16px;display:grid;place-items:center;border-radius:18px;background:#ffb54720;color:#ffc36b;font-size:32px}",
    "#nd-vpn-warning h2{margin:0 0 10px;font-size:clamp(22px,5vw,29px);color:#fff}",
    "#nd-vpn-warning p{margin:9px 0;color:#c4cde0}",
    "#nd-vpn-warning .nd-vpn-country{display:inline-block;margin:8px 0;padding:5px 10px;border:1px solid #53617b;border-radius:999px;color:#dce7ff;font-size:12px}",
    "#nd-vpn-warning .nd-vpn-note{font-size:12px;color:#9eabc4}",
    "#nd-vpn-warning button{margin-top:16px;padding:12px 22px;border:0;border-radius:11px;background:linear-gradient(100deg,#25c5ec,#7867f8);color:#fff;font:700 14px system-ui;cursor:pointer}",
    "#nd-vpn-warning button:disabled{opacity:.65;cursor:wait}",
    "#nd-vpn-warning .nd-vpn-status{min-height:22px;margin-top:12px;font-size:12px;color:#ffcf86}"
  ].join("");
  (document.head || document.documentElement).appendChild(style);

  function showWarning(data) {
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "nd-vpn-warning";
      overlay.setAttribute("role", "alertdialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-labelledby", "nd-vpn-title");
      overlay.innerHTML =
        '<section class="nd-vpn-card">' +
          '<div class="nd-vpn-icon" aria-hidden="true">⚠</div>' +
          '<h2 id="nd-vpn-title">ND TOOLS SECURITY WARNING</h2>' +
          '<p class="nd-vpn-message"></p>' +
          '<span class="nd-vpn-country"></span>' +
          '<p>Please turn OFF your VPN or Proxy. ND TOOLS will automatically check again and open the website when your normal connection is detected.</p>' +
          '<button type="button" class="nd-vpn-retry">Check again</button>' +
          '<p class="nd-vpn-status" role="status" aria-live="polite">Automatic checking is active.</p>' +
          '<p class="nd-vpn-note">VPN detection is based on public IP information and may occasionally be inaccurate.</p>' +
        '</section>';
      document.body.appendChild(overlay);
      overlay.querySelector(".nd-vpn-retry").addEventListener("click", checkConnection);
    }
    const types = Array.isArray(data.types) && data.types.length ? data.types.join(" / ") : "VPN or Proxy";
    overlay.querySelector(".nd-vpn-message").textContent = types + " connection detected.";
    overlay.querySelector(".nd-vpn-country").textContent = data.country ? "Detected country: " + data.country : "Global connection check";
    overlay.hidden = false;
  }

  function hideWarning() {
    if (overlay) {
      overlay.remove();
      overlay = null;
    }
  }

  async function checkConnection() {
    if (checking) return;
    checking = true;
    const retry = overlay && overlay.querySelector(".nd-vpn-retry");
    const status = overlay && overlay.querySelector(".nd-vpn-status");
    if (retry) {
      retry.disabled = true;
      retry.textContent = "Checking…";
    }
    if (status) status.textContent = "Checking your current connection…";

    try {
      const response = await fetch(CHECK_URL, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        headers: { "Accept": "application/json" }
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok !== true) throw new Error("VPN check unavailable");
      const detected = result.detected === true || String(result.detected).toLowerCase() === "yes" ||
        (Array.isArray(result.types) && result.types.length > 0);
      if (detected) showWarning(result);
      else hideWarning();
    } catch (error) {
      if (overlay) {
        const message = overlay.querySelector(".nd-vpn-message");
        if (message) message.textContent = "Unable to verify this connection. Website access is paused until the security check succeeds.";
      }
      if (status) status.textContent = "Connection check unavailable. Automatic retry will continue.";
      else showWarning({ types: ["Security check unavailable"], country: null });
      console.warn("ND TOOLS VPN check:", error);
    } finally {
      checking = false;
      const currentRetry = overlay && overlay.querySelector(".nd-vpn-retry");
      if (currentRetry) {
        currentRetry.disabled = false;
        currentRetry.textContent = "Check again";
      }
    }
  }

  function start() {
    showWarning({ types: ["Security check"], country: null });
    overlay.querySelector(".nd-vpn-message").textContent = "Checking your connection before opening ND TOOLS…";
    overlay.querySelector(".nd-vpn-status").textContent = "Website access is paused during the check.";
    checkConnection();
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(checkConnection, POLL_MS);
    window.addEventListener("online", checkConnection);
    window.addEventListener("pageshow", checkConnection);
    window.addEventListener("focus", checkConnection);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) checkConnection();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();