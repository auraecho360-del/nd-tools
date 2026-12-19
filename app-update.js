import { Capacitor } from "https://esm.sh/@capacitor/core@7";
import { App } from "https://esm.sh/@capacitor/app@7";
import { Browser } from "https://esm.sh/@capacitor/browser@7";

(async () => {
  if (!Capacitor.isNativePlatform()) return;

  const style = document.createElement("style");
  style.textContent = `
    #nd-apk-update-dock{position:fixed;z-index:2147483600;right:14px;top:14px;font:14px/1.45 Arial,sans-serif;color:#fff}
    #nd-apk-update-button{border:1px solid #52627f;background:#14233b;color:#fff;border-radius:10px;padding:10px 14px;box-shadow:0 5px 20px #0005;font-weight:600;cursor:pointer}
    #nd-apk-update-button:disabled{opacity:.65;cursor:wait}
    #nd-apk-update-toast{display:none;margin-top:8px;max-width:300px;padding:12px;background:#17243a;border:1px solid #52627f;border-radius:10px;box-shadow:0 5px 20px #0005}
    #nd-apk-update-toast.visible{display:block}
  `;
  document.head.appendChild(style);

  const dock = document.createElement("div");
  dock.id = "nd-apk-update-dock";
  dock.innerHTML = '<button id="nd-apk-update-button" type="button">Check for Updates</button><div id="nd-apk-update-toast" role="status" aria-live="polite">Check for the latest ND TOOLS version.</div>';
  document.body.appendChild(dock);

  const button = dock.querySelector("#nd-apk-update-button");
  const toast = dock.querySelector("#nd-apk-update-toast");
  let downloadUrl = "";
  let checking = false;
  let toastTimer;

  const showToast = (message, persistent = false) => {
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(toastTimer);
    if (!persistent) toastTimer = setTimeout(() => toast.classList.remove("visible"), 4500);
  };

  const checkForUpdate = async () => {
    if (checking) return;
    checking = true;
    button.disabled = true;
    button.textContent = "Checking...";
    downloadUrl = "";
    try {
      const [appInfo, response] = await Promise.all([
        App.getInfo(),
        fetch("https://api.github.com/repos/auraecho360-del/nd-tools/releases/latest", {
          headers: { "Accept": "application/vnd.github+json" },
          cache: "no-store"
        })
      ]);

      if (!response.ok) throw new Error("Could not contact the update server.");
      const release = await response.json();
      const match = String(release.tag_name || "").match(/^nd-tools-build-(\\d+)$/);
      const apk = (release.assets || []).find(asset => asset.name === "ND-TOOLS-Android.apk");
      if (!match || !apk?.browser_download_url) throw new Error("Latest APK release was not found.");

      const current = Number(String(appInfo.version || "0").split(".").pop());
      const latest = Number(match[1]);
      if (!Number.isFinite(current) || !Number.isFinite(latest)) {
        throw new Error("Could not identify the installed app version.");
      }

      if (latest > current) {
        downloadUrl = apk.browser_download_url;
        button.textContent = "Download Update";
        showToast("A new ND TOOLS version is available. Tap Download Update, then open the downloaded APK to install it.", true);
      } else {
        button.textContent = "Check for Updates";
        showToast("ND TOOLS is up to date.");
      }
    } catch (error) {
      button.textContent = "Check for Updates";
      showToast(error?.message || "Update check failed. Please try again.");
      console.warn("ND TOOLS APK update check failed:", error);
    } finally {
      checking = false;
      button.disabled = false;
    }
  };

  button.addEventListener("click", async () => {
    if (downloadUrl) {
      try {
        await Browser.open({ url: downloadUrl });
        showToast("APK download opened. After downloading, tap the APK file and follow Android's install prompt.", true);
      } catch (error) {
        showToast("Could not open the download. Please try again.");
      }
      return;
    }
    await checkForUpdate();
  });

  await checkForUpdate();
})();
