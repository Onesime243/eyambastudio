import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('eyamba', {
  info: () => ipcRenderer.invoke('eyamba:info'),
  displays: () => ipcRenderer.invoke('eyamba:displays'),
  identifyDisplays: () => ipcRenderer.invoke('eyamba:identify'),
  chooseDirectory: () => ipcRenderer.invoke('eyamba:chooseDirectory'),
  chooseFiles: (filters?: { name: string; extensions: string[] }[]) => ipcRenderer.invoke('eyamba:chooseFiles', filters),
  openPath: (p: string) => ipcRenderer.invoke('eyamba:openPath', p),
  showInFolder: (p: string) => ipcRenderer.invoke('eyamba:showInFolder', p),
  openExternal: (url: string) => ipcRenderer.invoke('eyamba:openExternal', url),
  outputs: () => ipcRenderer.invoke('eyamba:outputs'),
});
