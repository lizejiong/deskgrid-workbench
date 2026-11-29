import { contextBridge, ipcRenderer } from 'electron'
import { channels, type AppSnapshot, type DeskGridBridge } from '../shared/model'

const bridge: DeskGridBridge = {
  snapshot: () => ipcRenderer.invoke(channels.snapshot),
  execute: (command) => ipcRenderer.invoke(channels.execute, command),
  subscribe: (listener) => {
    const receive = (_event: Electron.IpcRendererEvent, snapshot: AppSnapshot) => listener(snapshot)
    ipcRenderer.on(channels.changed, receive)
    return () => { ipcRenderer.removeListener(channels.changed, receive) }
  }
}

contextBridge.exposeInMainWorld('deskGrid', bridge)
