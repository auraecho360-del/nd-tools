const { contextBridge, ipcRenderer } = require("electron");

const desktopUpdater = {
  check: () => ipcRenderer.invoke("nd-update-check"),
  download: () => ipcRenderer.invoke("nd-update-download"),
  install: () => ipcRenderer.invoke("nd-update-install"),
  onStatus: callback => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("nd-update-status", listener);
    return () => ipcRenderer.removeListener("nd-update-status", listener);
  }
};
contextBridge.exposeInMainWorld("NDDesktopUpdater", desktopUpdater);
contextBridge.exposeInMainWorld("NDDesktopNotifications", {
  show: (title, body, data) => ipcRenderer.send("nd-call-desktop-notification", { title, body, data }),
  onClick: callback => {
    const listener = (_event, data) => callback(data || {});
    ipcRenderer.on("nd-call-notification-click", listener);
    return () => ipcRenderer.removeListener("nd-call-notification-click", listener);
  }
});

window.addEventListener("DOMContentLoaded", () => {
  const style = document.createElement("style");
  style.textContent = `
    #nd-update-dock{position:fixed;right:18px;top:18px;z-index:2147483647;font:13px/1.4 Arial,sans-serif;color:#fff}
    #nd-update-button{border:1px solid #52627f;background:#111d32;color:#fff;border-radius:10px;padding:9px 13px;cursor:pointer;box-shadow:0 4px 18px #0005}
    #nd-update-toast{display:none;margin-top:8px;max-width:310px;padding:12px 14px;border-radius:10px;background:#17243a;border:1px solid #52627f;box-shadow:0 4px 18px #0005}
    #nd-update-toast.show{display:block}
    #nd-update-action{margin-left:8px;border:0;border-radius:7px;padding:6px 10px;background:#4f8cff;color:#fff;cursor:pointer}
  `;
  document.head.appendChild(style);
  const dock = document.createElement("div");
  dock.id = "nd-update-dock";
  dock.innerHTML = '<button id="nd-update-button" type="button">Check for updates</button><div id="nd-update-toast" role="status"></div>';
  document.body.appendChild(dock);
  const button = dock.querySelector("#nd-update-button");
  const toast = dock.querySelector("#nd-update-toast");
  let updateReady = false;
  let installReady = false;
  let toastTimer;
  const show = (message, action) => {
    toast.textContent = message;
    if (action) {
      const actionButton = document.createElement("button");
      actionButton.id = "nd-update-action";
      actionButton.textContent = action.label;
      actionButton.addEventListener("click", action.run);
      toast.appendChild(actionButton);
    }
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3000);
  };
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Checking…";
    try {
      if (installReady) await desktopUpdater.install();
      else if (updateReady) await desktopUpdater.download();
      else await desktopUpdater.check();
    } catch (error) { show(error.message || "Could not check for updates."); }
    finally {
      button.disabled = false;
      button.textContent = installReady ? "Restart & update" : updateReady ? "Download update" : "Check for updates";
    }
  });
  desktopUpdater.onStatus(status => {
    if (status.state === "available") {
      updateReady = true;
      button.textContent = "Download update";
      show("A new ND TOOLS update is available.", {label:"Download update",run:()=>desktopUpdater.download()});
    } else if (status.state === "not-available") {
      updateReady = false;
      show("ND TOOLS is up to date.");
    } else if (status.state === "downloaded") {
      updateReady = false;
      installReady = true;
      button.textContent = "Restart & update";
      show("Update downloaded. Restart to install it.", {label:"Restart & update",run:()=>desktopUpdater.install()});
    } else if (status.state === "progress") {
      show("Downloading update: " + Math.round(status.percent || 0) + "%");
    } else if (status.state === "error") {
      show("Update error: " + (status.message || "Please try again."));
    } else if (status.state === "checking") {
      show("Checking for ND TOOLS updates…");
    }
  });
});
