const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage } = require("electron");
const { autoUpdater } = require("electron-updater");
const path = require("path");

const API_BASE = "https://nd-tools2.auraecho360.workers.dev";
const UPDATE_CHECK_INTERVAL = 6 * 60 * 60 * 1000;
let mainWindow;
let updateCheckInProgress = false;
let updateErrorShown = false;

function assertAppSender(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error("Unauthorized application request.");
  }
}

async function apiRequest(route, options = {}) {
  const candidates = route === "/chat" ? ["/chat", "/api/chat", "/"] : [route];
  let lastError = null;
  for (const candidate of candidates) {
    const response = await fetch(API_BASE + candidate, {
      ...options,
      headers: { "Content-Type": "application/json", ...(options.headers || {}) }
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 404 && candidate !== candidates[candidates.length - 1]) {
      lastError = new Error(data.error || "AI route not found at " + candidate);
      continue;
    }
    if (!response.ok) {
      const detail = data.error || "AI service error";
      throw new Error(detail + " (HTTP " + response.status + ", " + candidate + ")");
    }
    return data;
  }
  throw lastError || new Error("ND AI chat endpoint was not found.");
}

function sendUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("ndai:update-status", payload);
  }
}

async function checkForAppUpdates(manual = false) {
  if (!app.isPackaged) {
    if (manual) sendUpdateStatus({ status: "error", message: "Updates are available only in the installed app." });
    return null;
  }
  if (updateCheckInProgress) {
    if (manual) sendUpdateStatus({ status: "checking", message: "An update check is already running." });
    return null;
  }
  updateCheckInProgress = true;
  sendUpdateStatus({ status: "checking" });
  try {
    console.log("[ND AI updater] Checking for updates...");
    return await autoUpdater.checkForUpdates();
  } catch (error) {
    console.error("[ND AI updater] Update check failed:", error);
    sendUpdateStatus({ status: "error", message: "Could not check for updates. Check your internet connection." });
    return null;
  } finally {
    updateCheckInProgress = false;
  }
}

function configureAutoUpdates() {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = console;

  autoUpdater.on("checking-for-update", () => {
    console.log("[ND AI updater] Checking for updates.");
  });

  autoUpdater.on("update-available", info => {
    console.log("[ND AI updater] Update available:", info.version);
    if (mainWindow && !mainWindow.isDestroyed()) {
      sendUpdateStatus({ status: "available", version: info.version });
    }
  });

  autoUpdater.on("update-not-available", info => {
    console.log("[ND AI updater] App is up to date:", info.version);
    if (mainWindow && !mainWindow.isDestroyed()) {
      sendUpdateStatus({ status: "up-to-date", version: info.version });
    }
  });

  autoUpdater.on("download-progress", progress => {
    console.log("[ND AI updater] Download progress:", Math.round(progress.percent) + "%");
    if (mainWindow && !mainWindow.isDestroyed()) {
      sendUpdateStatus({ status: "downloading", percent: Math.round(progress.percent) });
    }
  });

  autoUpdater.on("error", error => {
    console.error("[ND AI updater] Error:", error);
    sendUpdateStatus({ status: "error", message: "The update could not be downloaded. Please try again." });
  });

  autoUpdater.on("update-downloaded", async info => {
    console.log("[ND AI updater] Update downloaded:", info.version);
    if (mainWindow && !mainWindow.isDestroyed()) {
      sendUpdateStatus({ status: "downloaded", version: info.version });
    }
    const options = {
      type: "info",
      title: "ND AI update is ready",
      message: "ND AI version " + info.version + " has been downloaded.",
      detail: "Restart ND AI now to install the update, or choose Later to install it when the app closes.",
      buttons: ["Restart now", "Later"],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    };
    try {
      const result = mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showMessageBox(mainWindow, options)
        : await dialog.showMessageBox(options);
      if (result.response === 0) autoUpdater.quitAndInstall();
    } catch (error) {
      console.error("[ND AI updater dialog]", error);
    }
  });

  // Give the app time to finish opening before checking GitHub Releases.
  setTimeout(() => {
    checkForAppUpdates();
    setInterval(checkForAppUpdates, UPDATE_CHECK_INTERVAL);
  }, 8000);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280, height: 850, minWidth: 900, minHeight: 620,
    title: "ND AI", autoHideMenuBar: true, backgroundColor: "#0b1020",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false, contextIsolation: true, sandbox: true, devTools: false
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try { const parsed = new URL(url); if (parsed.protocol === "https:") shell.openExternal(parsed.href); } catch (_) {}
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => { if (!url.startsWith("file://")) event.preventDefault(); });
  mainWindow.loadFile(path.join(__dirname, "index.html"));
  mainWindow.on("closed", () => { mainWindow = null; });
}

ipcMain.handle("ndai:update-check", async (event) => {
  assertAppSender(event);
  return checkForAppUpdates(true);
});

ipcMain.handle("ndai:session-get", async (event) => {
  assertAppSender(event);
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const fs = require("fs");
    const file = path.join(app.getPath("userData"), "account-session.bin");
    if (!fs.existsSync(file)) return null;
    return safeStorage.decryptString(fs.readFileSync(file));
  } catch (error) {
    console.error("[ND AI session read]", error);
    return null;
  }
});

ipcMain.handle("ndai:session-set", async (event, session) => {
  assertAppSender(event);
  if (typeof session !== "string" || session.length > 12000) throw new Error("Invalid account session.");
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure session storage is unavailable on this device.");
  const fs = require("fs");
  const file = path.join(app.getPath("userData"), "account-session.bin");
  fs.writeFileSync(file, safeStorage.encryptString(session), { mode: 0o600 });
  return true;
});

ipcMain.handle("ndai:session-clear", async (event) => {
  assertAppSender(event);
  const fs = require("fs");
  const file = path.join(app.getPath("userData"), "account-session.bin");
  try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (error) { console.error("[ND AI session clear]", error); }
  return true;
});

ipcMain.handle("ndai:chat", async (event, payload) => {
  assertAppSender(event);
  const messages = Array.isArray(payload) ? payload : payload?.messages;
  const memory = Array.isArray(payload) ? "" : payload?.memory;
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 12) {
    throw new Error("Please send a valid chat conversation.");
  }
  if (memory !== undefined && (typeof memory !== "string" || memory.length > 3000)) {
    throw new Error("Personal memory must be 3,000 characters or fewer.");
  }
  return apiRequest("/chat", {
    method: "POST",
    body: JSON.stringify({ messages, memory: memory || "" })
  });
});

ipcMain.handle("ndai:image", async (event, prompt) => {
  assertAppSender(event);
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 1200) throw new Error("Enter an image description (up to 1,200 characters).");
  return apiRequest("/generate", { method: "POST", body: JSON.stringify({ prompt: prompt.trim() }) });
});

ipcMain.handle("ndai:video-create", async (event, payload) => {
  assertAppSender(event);
  if (!payload || typeof payload.prompt !== "string" || payload.prompt.length > 1000) throw new Error("Enter a video description (up to 1,000 characters).");
  return apiRequest("/video/create", { method: "POST", body: JSON.stringify(payload) });
});

ipcMain.handle("ndai:video-status", async (event, videoId) => {
  assertAppSender(event);
  if (typeof videoId !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(videoId)) throw new Error("A valid video task ID is required.");
  return apiRequest("/video/status?video_id=" + encodeURIComponent(videoId));
});

app.whenReady().then(() => {
  createWindow();
  configureAutoUpdates();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
