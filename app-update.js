import { Capacitor } from "https://esm.sh/@capacitor/core@7";
import { App } from "https://esm.sh/@capacitor/app@7";
import { Browser } from "https://esm.sh/@capacitor/browser@7";

(async () => {
  if (!Capacitor.isNativePlatform()) return;
  const style = document.createElement("style");
  style.textContent = `
    #nd-apk-update-dock{position:fixed;z-index:2147483600;right:14px;top:14px;font:14px/1.45 Arial,sans-serif;color:#fff}
    #nd-apk-update-button{display:none;border:1px solid #52627f;background:#14233b;color:#fff;border-radius:10px;padding:10px 14px;box-shadow:0 5px 20px #0005}
    #nd-apk-update-toast{display:none;margin-top:8px;max-width:300px;padding:12px;background:#17243a;border:1px solid #52627f;border-radius:10px;box-shadow:0 5px 20px #0005}
    #nd-apk-update-toast.visible{display:block}
  `;
  document.head.appendChild(style);
  const dock = document.createElement("div");
  dock.id = "nd-apk-update-dock";
  dock.innerHTML = '<button id="nd-apk-update-button" type="button">Update ND TOOLS</button><div id="nd-apk-update-toast" role="status"></div>';
  document.body.appendChild(dock);
  const button = dock.querySelector("#nd-apk-update-button");
  const toast = dock.querySelector("#nd-apk-update-toast");
  let downloadUrl = "";
  let toastTimer;
  const showToast = message => {
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("visible"), 3000);
  };
  button.addEventListener("click", async () => {
    if (!downloadUrl) return;
    try { await Browser.open({url:downloadUrl}); }
    catch (_) { window.open(downloadUrl, "_blank", "noopener"); }
  });
  try {
    const [appInfo, response] = await Promise.all([
      App.getInfo(),
      fetch("https://api.github.com/repos/auraecho360-del/nd-tools/releases/latest", {
        headers:{"Accept":"application/vnd.github+json"}, cache:"no-store"
      })
    ]);
    if (!response.ok) return;
    const release = await response.json();
    const match = String(release.tag_name || "").match(/^nd-tools-build-(\d+)$/);
    if (!match) return;
    const current = Number(String(appInfo.version || "0").split(".").pop());
    const latest = Number(match[1]);
    const apk = (release.assets || []).find(asset => asset.name === "ND-TOOLS-Android.apk");
    if (!apk || !Number.isFinite(current) || latest <= current) return;
    downloadUrl = apk.browser_download_url;
    button.style.display = "inline-block";
    showToast("A new ND TOOLS Android update is available.");
  } catch (error) { console.warn("ND TOOLS APK update check failed:", error); }
})();
