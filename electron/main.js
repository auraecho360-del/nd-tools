const { app, BrowserWindow, shell, session, ipcMain, Notification } = require("electron");
const { autoUpdater } = require("electron-updater");

const SITE_URL = "https://auraecho360-del.github.io/nd-tools/";
const SITE_ORIGIN = new URL(SITE_URL).origin;

function isTrustedSite(rawUrl) {
  try { return new URL(rawUrl).origin === SITE_ORIGIN; }
  catch (_) { return false; }
}
function isAllowedOAuthNavigation(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (
      isTrustedSite(rawUrl) || host === "accounts.google.com" ||
      host.endsWith(".google.com") || host === "uphuqwvhnocdjgadwuxt.supabase.co"
    );
  } catch (_) { return false; }
}
function configureMediaPermissions() {
  const appSession = session.defaultSession;
  appSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestUrl = details?.requestingUrl || webContents.getURL();
    callback(permission === "media" && isTrustedSite(requestUrl));
  });
  appSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) =>
    permission === "media" && isTrustedSite(requestingOrigin));
}
function sendUpdateStatus(status) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("nd-update-status", status);
  }
}
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.on("checking-for-update", () => sendUpdateStatus({state:"checking"}));
autoUpdater.on("update-available", info => sendUpdateStatus({state:"available",version:info.version}));
autoUpdater.on("update-not-available", () => sendUpdateStatus({state:"not-available"}));
autoUpdater.on("download-progress", progress => sendUpdateStatus({state:"progress",percent:progress.percent}));
autoUpdater.on("update-downloaded", info => sendUpdateStatus({state:"downloaded",version:info.version}));
autoUpdater.on("error", error => sendUpdateStatus({state:"error",message:error.message}));
ipcMain.on("nd-call-desktop-notification", (event, payload = {}) => {
  const title = String(payload.title || "ND CALL").slice(0, 80);
  const body = String(payload.body || "You have a new notification.").slice(0, 180);
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title, body, silent: false, urgency: payload.data?.type === "call" ? "critical" : "normal" });
  notification.on("click", () => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); win.webContents.send("nd-call-notification-click", payload.data || {}); }
  });
  notification.show();
});
ipcMain.handle("nd-update-check", async () => {
  if (!app.isPackaged) return {state:"development"};
  return autoUpdater.checkForUpdates();
});
ipcMain.handle("nd-update-download", async () => autoUpdater.downloadUpdate());
ipcMain.handle("nd-update-install", () => {
  autoUpdater.quitAndInstall();
  return true;
});

function createWindow() {
  const win = new BrowserWindow({
    width:1440, height:920, minWidth:900, minHeight:650,
    title:"ND TOOLS", autoHideMenuBar:true, backgroundColor:"#0b1020",
    webPreferences:{
      nodeIntegration:false, contextIsolation:true, sandbox:true, devTools:false,
      preload: require("path").join(__dirname, "preload.js")
    }
  });
  win.webContents.setUserAgent(win.webContents.getUserAgent() + " NDToolsElectron");
  win.webContents.setWindowOpenHandler(({url}) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:" && parsed.origin !== SITE_ORIGIN) shell.openExternal(parsed.href);
    } catch (_) {}
    return {action:"deny"};
  });
  win.webContents.on("will-navigate", (event,url) => {
    if (!isAllowedOAuthNavigation(url)) {
      event.preventDefault();
      if (url.startsWith("https://")) shell.openExternal(url);
    }
  });
  win.loadURL(SITE_URL);
  win.webContents.once("did-finish-load", () => {
    if (app.isPackaged) setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 1800);
  });
}
app.whenReady().then(() => {
  configureMediaPermissions();
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
