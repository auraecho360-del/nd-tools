const { app, BrowserWindow, shell, session } = require("electron");

const SITE_URL = "https://auraecho360-del.github.io/nd-tools/";
const SITE_ORIGIN = new URL(SITE_URL).origin;

function isTrustedSite(rawUrl) {
  try {
    return new URL(rawUrl).origin === SITE_ORIGIN;
  } catch (_) {
    return false;
  }
}

function isAllowedOAuthNavigation(rawUrl) {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (
      isTrustedSite(rawUrl) ||
      host === "accounts.google.com" ||
      host.endsWith(".google.com") ||
      host === "uphuqwvhnocdjgadwuxt.supabase.co"
    );
  } catch (_) {
    return false;
  }
}

function configureMediaPermissions() {
  const appSession = session.defaultSession;
  appSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestUrl = details?.requestingUrl || webContents.getURL();
    const allowed = permission === "media" && isTrustedSite(requestUrl);
    callback(allowed);
  });
  appSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    return permission === "media" && isTrustedSite(requestingOrigin);
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 650,
    title: "ND TOOLS",
    autoHideMenuBar: true,
    backgroundColor: "#0b1020",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      devTools: false
    }
  });

  win.webContents.setUserAgent(win.webContents.getUserAgent() + " NDToolsElectron");
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:" && parsed.origin !== SITE_ORIGIN) {
        shell.openExternal(parsed.href);
      }
    } catch (_) {}
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    try {
      if (!isAllowedOAuthNavigation(url)) {
        event.preventDefault();
        if (url.startsWith("https://")) shell.openExternal(url);
      }
    } catch (_) {
      event.preventDefault();
    }
  });

  win.loadURL(SITE_URL);
}

app.whenReady().then(() => {
  configureMediaPermissions();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
