const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ndAI", {
  chat: (messages) => ipcRenderer.invoke("ndai:chat", messages),
  generateImage: (prompt) => ipcRenderer.invoke("ndai:image", prompt),
  createVideo: (payload) => ipcRenderer.invoke("ndai:video-create", payload),
  getVideoStatus: (videoId) => ipcRenderer.invoke("ndai:video-status", videoId)
});
