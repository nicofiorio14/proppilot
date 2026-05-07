const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    openFile: () => ipcRenderer.invoke('dialog:openFile'),
    parseMT5: (filePath) => ipcRenderer.invoke('file:parseMT5', filePath),
    
    // Funciones de Seguridad (Backup)
    saveBackup: (content) => ipcRenderer.invoke('backup:save', content),
    loadBackup: () => ipcRenderer.invoke('backup:load'),

    // Persistencia Local (JSON)
    storeData: (key, data) => ipcRenderer.invoke('data:store', key, data),
    getData: (key) => ipcRenderer.invoke('data:get', key),

    // Auto-updater
    onUpdateAvailable: (callback) => ipcRenderer.on('update-available', callback)
});