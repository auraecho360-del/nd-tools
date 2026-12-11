const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ndAI", {
  chat: (messages, memory = "") => ipcRenderer.invoke("ndai:chat", { messages, memory }),
  checkForUpdates: () => ipcRenderer.invoke("ndai:update-check"),
  onUpdateStatus: (callback) => {
    if (typeof callback !== "function") return () => {};
    const listener = (_event, status) => callback(status);
    ipcRenderer.on("ndai:update-status", listener);
    return () => ipcRenderer.removeListener("ndai:update-status", listener);
  },
  getAuthSession: () => ipcRenderer.invoke("ndai:session-get"),
  setAuthSession: (session) => ipcRenderer.invoke("ndai:session-set", session),
  clearAuthSession: () => ipcRenderer.invoke("ndai:session-clear"),
  generateImage: (prompt) => ipcRenderer.invoke("ndai:image", prompt),
  createVideo: (payload) => ipcRenderer.invoke("ndai:video-create", payload),
  getVideoStatus: (videoId) => ipcRenderer.invoke("ndai:video-status", videoId)
});
