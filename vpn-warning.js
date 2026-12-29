(() => {
  "use strict";

  // VPN / Proxy detection is informational only.
  // It must never block, cover, redirect, or restrict access to ND TOOLS.
  const CHECK_URL = "https://nd-tools.auraecho360.workers.dev/security/vpn-check";

  async function checkConnection() {
    try {
      const response = await fetch(CHECK_URL, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        headers: { "Accept": "application/json" }
      });
      if (!response.ok) return;
      const result = await response.json().catch(() => null);
      if (result && result.ok === true && result.detected === true) {
        console.info("ND TOOLS: VPN / Proxy connection detected. Access remains allowed.");
      }
    } catch (error) {
      // A failed security lookup must never affect site availability.
      console.debug("ND TOOLS: Optional VPN check unavailable.");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", checkConnection, { once: true });
  } else {
    checkConnection();
  }
})();