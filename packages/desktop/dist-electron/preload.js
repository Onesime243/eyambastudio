"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
electron_1.contextBridge.exposeInMainWorld('eyamba', {
    info: () => electron_1.ipcRenderer.invoke('eyamba:info'),
    displays: () => electron_1.ipcRenderer.invoke('eyamba:displays'),
    identifyDisplays: () => electron_1.ipcRenderer.invoke('eyamba:identify'),
    chooseDirectory: () => electron_1.ipcRenderer.invoke('eyamba:chooseDirectory'),
    chooseFiles: (filters) => electron_1.ipcRenderer.invoke('eyamba:chooseFiles', filters),
    openPath: (p) => electron_1.ipcRenderer.invoke('eyamba:openPath', p),
    showInFolder: (p) => electron_1.ipcRenderer.invoke('eyamba:showInFolder', p),
    openExternal: (url) => electron_1.ipcRenderer.invoke('eyamba:openExternal', url),
    outputs: () => electron_1.ipcRenderer.invoke('eyamba:outputs'),
});
//# sourceMappingURL=preload.js.map