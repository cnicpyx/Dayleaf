import { app, BrowserWindow, ipcMain, session, Menu } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readQuota } from './quota'
import { NativeStore } from './store'
import { liveTasks, toggle, widget } from '../core/model'

const store = new NativeStore()
app.commandLine.appendSwitch('disable-background-networking')
const index = join(__dirname, '../dist/index.html')
const url = pathToFileURL(index).href
let win: BrowserWindow | null
let mini: BrowserWindow | null
const writes = new Set<Promise<unknown>>()
async function persist<T>(operation: Promise<T>) {
  writes.add(operation)
  try {
    return await operation
  } finally {
    writes.delete(operation)
  }
}
const webPreferences = {
  preload: join(__dirname, 'preload.cjs'),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
}
function reveal() {
  if (!win) return openWindow()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
function compact() {
  if (mini) {
    mini.show()
    mini.focus()
    return
  }
  mini = new BrowserWindow({
    width: 326,
    height: 330,
    minWidth: 270,
    minHeight: 160,
    frame: false,
    show: false,
    alwaysOnTop: true,
    backgroundColor: '#f6f8f5',
    title: 'Dayleaf · 待办小窗',
    webPreferences,
  })
  mini.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mini.webContents.on('will-navigate', (e) => e.preventDefault())
  mini.on('closed', () => {
    mini = null
  })
  mini.once('ready-to-show', () => mini?.show())
  void mini.loadFile(index, { hash: 'compact' })
}
function openWindow() {
  win = new BrowserWindow({
    title: 'Dayleaf · 页间',
    width: 1200,
    height: 840,
    minWidth: 365,
    minHeight: 520,
    backgroundColor: '#ffffff',
    show: false,
    autoHideMenuBar: true,
    webPreferences,
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.on('closed', () => {
    win = null
  })
  win.once('ready-to-show', () => win?.show())
  void win.loadFile(index)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('before-quit', (e) => {
    if (!writes.size) return
    e.preventDefault()
    void Promise.allSettled([...writes]).then(() => app.quit())
  })
  app.on('second-instance', reveal)
  app.whenReady().then(() => {
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
    session.defaultSession.setPermissionRequestHandler((_contents, _perm, callback) => callback(false))
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_d, cb) =>
      cb({ cancel: true }),
    )
    ipcMain.handle('dayleaf', async (e, method, params) => {
      if (e.senderFrame?.url === url + '#compact' && e.senderFrame === mini?.webContents.mainFrame) {
        switch (method) {
          case 'showMain':
            reveal()
            return true
          case 'closeCompact':
            mini?.close()
            return true
          case 'snapshot':
            return JSON.parse(widget((await store.read()).db))
          case 'complete': {
            const db = await persist(
              store.update((d) => {
                const task = liveTasks(d).find((t) => t.id === params.id)
                if (task && !task.doneAt && task.due === params.due) toggle(d, task)
              }),
            )
            win?.webContents.send('changed')
            return JSON.parse(widget(db))
          }
          default:
            throw Error('小窗操作不可用')
        }
      }
      if (e.senderFrame?.url !== url || e.senderFrame !== win?.webContents.mainFrame) throw Error('未知来源')
      switch (method) {
        case 'compact':
          compact()
          return true
        case 'read': {
          const { db, settings } = await store.read()
          return { data: JSON.stringify(db), settings: JSON.stringify(settings) }
        }
        case 'save':
          return JSON.stringify(await persist(store.save(JSON.parse(params.data))))
        case 'settings':
          await persist(store.configure(JSON.parse(params.settings)))
          return true
        case 'assetRead':
          return store.assetRead(params.path)
        case 'assetWrite':
          return persist(store.assetWrite(params.path, params.base64))
        case 'quota':
          return readQuota()
        case 'sync':
          return JSON.stringify(await store.sync())
        default:
          throw Error('未知操作')
      }
    })
    openWindow()
    app.on('activate', reveal)
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
