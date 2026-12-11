const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ndAI", {
  chat: (messages, memory = "") => ipcRenderer.invoke("ndai:chat", { messages, memory }),
  getAuthSession: () => ipcRenderer.invoke("ndai:session-get"),
  setAuthSession: (session) => ipcRenderer.invoke("ndai:session-set", session),
  clearAuthSession: () => ipcRenderer.invoke("ndai:session-clear"),
  generateImage: (prompt) => ipcRenderer.invoke("ndai:image", prompt),
  createVideo: (payload) => ipcRenderer.invoke("ndai:video-create", payload),
  getVideoStatus: (videoId) => ipcRenderer.invoke("ndai:video-status", videoId)
});
