const { app, BrowserWindow, shell } = require("electron");

const SITE_URL = "https://auraecho360-del.github.io/nd-tools/";
const SITE_ORIGIN = new URL(SITE_URL).origin;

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
      if (new URL(url).origin !== SITE_ORIGIN) {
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
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
