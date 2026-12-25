import { contextBridge, ipcRenderer } from 'electron'
ipcRenderer.on('changed', () => window.dispatchEvent(new Event('dayleaf-changed')))
contextBridge.exposeInMainWorld('dayleaf', {
  invoke: (method: string, params: unknown) => ipcRenderer.invoke('dayleaf', method, params),
})
