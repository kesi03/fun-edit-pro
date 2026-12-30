const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('funEdit', {
  plugins: {
    home: () => ipcRenderer.invoke('plugins:home'),
    list: () => ipcRenderer.invoke('plugins:list'),
    read: (manifestPath) => ipcRenderer.invoke('plugins:read', manifestPath),
    openHome: () => ipcRenderer.invoke('plugins:openHome'),
  }
});
