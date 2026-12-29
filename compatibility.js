(function () {
  "use strict";

  // Clipboard fallback for browsers without the Async Clipboard API.
  window.ndCopyText = async function (value) {
    const text = String(value == null ? "" : value);
    if (!text) return false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) {
        // Continue to the selection-based fallback.
      }
    }

    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.top = "0";
    field.style.left = "-9999px";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.focus();
    field.select();
    field.setSelectionRange(0, field.value.length);

    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch (error) {
      copied = false;
    }
    field.remove();
    return copied;
  };

  // Register the PWA only on secure origins and when the browser supports it.
  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", function () {
      const script = document.createElement("script");
      // Resolve from this page so GitHub Pages project paths work correctly.
      const swUrl = new URL("./service-worker.js", window.location.href);
      navigator.serviceWorker.register(swUrl.href, { scope: "./", updateViaCache: "none" })
        .then(function (registration) { return registration.update(); })
        .catch(function (error) { console.warn("ND TOOLS offline mode could not be enabled:", error); });
    }, { once: true });
  }
})();
