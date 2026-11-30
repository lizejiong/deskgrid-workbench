import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerMonitor,
  screen,
  session,
  Tray,
  type IpcMainInvokeEvent
} from 'electron'
import { autoUpdater } from 'electron-updater'
import {
  channels,
  isCommand,
  phaseLabels,
  type ActionResult,
  type AppSnapshot,
  type Phase,
  type Point
} from '../shared/model'
import { JsonStorage } from './storage'
import { createUpdates } from './updates'
import { Workbench } from './workbench'

const appName = '桌格'
const appId = 'com.deskgrid.workbench'
const titleBarHeight = 58
const floatingSize = { width: 311, height: 106 }

app.setName(appName)
const profile = app.commandLine.getSwitchValue('user-data-dir')
if (profile) {
  const directory = resolve(profile)
  mkdirSync(directory, { recursive: true })
  app.setPath('userData', directory)
}

if (app.requestSingleInstanceLock()) {
  void app.whenReady().then(startWorkbench)
} else {
  app.quit()
}

function asset(name: string): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'deskgrid', name)
    : join(app.getAppPath(), 'resources', name)
}

function windowColors() {
  return nativeTheme.shouldUseDarkColors
    ? { color: '#292f2a', symbolColor: '#f1f3ed', background: '#202521' }
    : { color: '#fffefa', symbolColor: '#202a24', background: '#f4f4ee' }
}

function floatingPosition(point: Point | null, size = floatingSize): Point {
  if (point && screen.getAllDisplays().some(({ workArea }) =>
    point.x >= workArea.x && point.y >= workArea.y &&
    point.x + size.width <= workArea.x + workArea.width &&
    point.y + size.height <= workArea.y + workArea.height
  )) return point

  const area = screen.getPrimaryDisplay().workArea
  return {
    x: area.x + Math.max(0, area.width - size.width - 16),
    y: area.y + Math.max(0, Math.min(16, area.height - size.height))
  }
}

function loadRenderer(window: BrowserWindow, view: 'main' | 'float'): Promise<void> {
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-attach-webview', (event) => event.preventDefault())
  const devServer = process.env.ELECTRON_RENDERER_URL
  if (devServer && !app.isPackaged) {
    const url = new URL(devServer)
    url.searchParams.set('view', view)
    return window.loadURL(url.toString())
  }
  return window.loadFile(join(__dirname, '../renderer/index.html'), { query: { view } })
}

function startWorkbench(): void {
  if (process.platform === 'win32') app.setAppUserModelId(appId)
  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))

  const icon = nativeImage.createFromPath(asset('icon.ico'))
  const preferences: Electron.WebPreferences = {
    preload: join(__dirname, '../preload/index.js'),
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false
  }

  let main: BrowserWindow | null = null
  let floating: BrowserWindow | null = null
  let tray: Tray | null = null
  let floatVisible = false
  let floatReady = false
  let closing = false
  let sequence = 0
  let moveSave: ReturnType<typeof setTimeout> | undefined
  const notifications = new Set<Notification>()
  const store = new JsonStorage(join(app.getPath('userData'), 'workbench.json'))
  const workbench = new Workbench(store, notifyStageEnded)
  const updates = createUpdates(
    app.isPackaged && process.platform === 'win32' ? autoUpdater : null,
    app.getVersion(),
    publish
  )

  function isClosing(): boolean {
    return closing || updates.installing
  }

  function snapshot(): AppSnapshot {
    return {
      ...workbench.view(),
      floatVisible,
      theme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light',
      update: updates.view(),
      sequence: ++sequence
    }
  }

  function publish(): void {
    const latest = snapshot()
    for (const window of [main, floating]) {
      if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) {
        window.webContents.send(channels.changed, latest)
      }
    }
  }

  function notifyStageEnded(phase: Phase, next: Phase): void {
    if (isClosing() || !Notification.isSupported()) return
    const notice = new Notification({
      title: appName + ' · ' + phaseLabels[phase] + '结束',
      body: phaseLabels[next] + '已就绪',
      icon
    })
    notifications.add(notice)
    const release = () => { notifications.delete(notice) }
    notice.once('close', release)
    notice.once('failed', release)
    notice.once('click', () => {
      release()
      showMain()
    })
    setTimeout(release, 5 * 60_000).unref()
    notice.show()
  }

  function createMain(): BrowserWindow {
    const { background, ...overlay } = windowColors()
    const window = new BrowserWindow({
      width: 1080,
      height: 650,
      minWidth: 500,
      minHeight: 500,
      show: false,
      icon,
      title: appName,
      backgroundColor: background,
      titleBarStyle: 'hidden',
      titleBarOverlay: { ...overlay, height: titleBarHeight },
      webPreferences: preferences
    })
    main = window
    window.once('ready-to-show', () => window.show())
    window.on('close', (event) => {
      if (isClosing()) return
      event.preventDefault()
      window.hide()
    })
    window.on('session-end', () => {
      keepFloatingInWorkArea()
      workbench.prepareQuit()
    })
    window.once('closed', () => { if (main === window) main = null })
    void loadRenderer(window, 'main').catch((error: unknown) => {
      console.error('Unable to load the DeskGrid window', error)
    })
    return window
  }

  function showMain(): void {
    const window = main ?? createMain()
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }

  function keepFloatingInWorkArea(): void {
    if (!floating || floating.isDestroyed()) return
    const bounds = floating.getBounds()
    const target = floatingPosition(bounds, bounds)
    if (target.x !== bounds.x || target.y !== bounds.y) floating.setPosition(target.x, target.y)
    workbench.rememberFloatingPosition({ x: target.x, y: target.y })
  }

  function showFloating(window: BrowserWindow): void {
    window.showInactive()
    setImmediate(() => {
      // Explorer can demote the default floating level during window placement.
      if (!window.isDestroyed() && window.isVisible()) window.setAlwaysOnTop(true, 'pop-up-menu')
    })
  }

  function createFloating(): BrowserWindow {
    const window = new BrowserWindow({
      ...floatingSize,
      ...floatingPosition(workbench.floatingPosition),
      frame: false,
      transparent: true,
      hasShadow: false,
      alwaysOnTop: true,
      show: false,
      skipTaskbar: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      icon,
      title: appName + ' · 桌面倒计时',
      webPreferences: preferences
    })
    floating = window
    floatReady = false
    window.once('ready-to-show', () => {
      floatReady = true
      if (floatVisible) showFloating(window)
    })
    window.on('move', () => {
      clearTimeout(moveSave)
      moveSave = setTimeout(() => {
        keepFloatingInWorkArea()
        publish()
      }, 180)
    })
    window.on('close', (event) => {
      if (isClosing()) return
      event.preventDefault()
      setFloatVisible(false)
    })
    window.once('closed', () => {
      if (floating === window) {
        floating = null
        floatReady = false
        floatVisible = false
      }
    })
    void loadRenderer(window, 'float').catch((error: unknown) => {
      console.error('Unable to load the DeskGrid floating timer', error)
      floatVisible = false
      updateTrayMenu()
      publish()
    })
    return window
  }

  function setFloatVisible(visible: boolean): void {
    floatVisible = visible
    if (visible) {
      const window = floating ?? createFloating()
      keepFloatingInWorkArea()
      if (floatReady) showFloating(window)
    } else if (floating) {
      keepFloatingInWorkArea()
      floating.hide()
    }
    updateTrayMenu()
    publish()
  }

  function trayIcon(): Electron.NativeImage {
    const dark = nativeTheme.shouldUseDarkColorsForSystemIntegratedUI
    return nativeImage.createFromPath(asset(dark ? 'tray-dark.ico' : 'tray-light.ico'))
  }

  function updateTrayMenu(): void {
    tray?.setContextMenu(Menu.buildFromTemplate([
      { label: '打开工作台', click: showMain },
      {
        label: floatVisible ? '隐藏倒计时浮窗' : '显示倒计时浮窗',
        click: () => setFloatVisible(!floatVisible)
      },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() }
    ]))
  }

  function validSender(event: IpcMainInvokeEvent): boolean {
    return Boolean(event.senderFrame && event.senderFrame === event.sender.mainFrame &&
      (event.sender === main?.webContents || event.sender === floating?.webContents))
  }

  function saveBeforeQuit(): boolean {
    clearTimeout(moveSave)
    keepFloatingInWorkArea()
    return workbench.prepareQuit()
  }

  ipcMain.handle(channels.snapshot, (event) => {
    if (!validSender(event)) throw new Error('Unknown DeskGrid window')
    workbench.tick()
    return snapshot()
  })
  ipcMain.handle(channels.execute, (event, command: unknown): ActionResult => {
    if (!validSender(event) || !isCommand(command)) {
      return { ok: false, message: '无法处理此操作。' }
    }
    if (isClosing()) return { ok: false, message: '桌格正在退出。' }
    if (event.sender === floating?.webContents && command.type !== 'retry-storage' &&
        command.type !== 'show-float' && command.type !== 'control-timer') {
      return { ok: false, message: '请在工作台完成此操作。' }
    }
    if (command.type === 'show-float') {
      setFloatVisible(command.visible)
      return { ok: true }
    }
    if (command.type === 'check-update') {
      void updates.check()
      return { ok: true }
    }
    if (command.type === 'install-update') {
      const result = updates.install(saveBeforeQuit)
      if (!result.ok) publish()
      return result
    }
    const result = workbench.execute(command)
    publish()
    return result
  })

  tray = new Tray(trayIcon())
  tray.setToolTip(appName)
  tray.on('click', showMain)
  updateTrayMenu()
  createMain()
  const ticker = setInterval(() => { if (workbench.tick()) publish() }, 200)
  const displaysChanged = () => {
    keepFloatingInWorkArea()
    publish()
  }
  screen.on('display-removed', displaysChanged)
  screen.on('display-metrics-changed', displaysChanged)
  nativeTheme.on('updated', () => {
    const { background, ...overlay } = windowColors()
    main?.setBackgroundColor(background)
    main?.setTitleBarOverlay({ ...overlay, height: titleBarHeight })
    tray?.setImage(trayIcon())
    publish()
  })
  powerMonitor.on('suspend', () => {
    workbench.pauseForSleep()
    publish()
  })
  powerMonitor.on('resume', () => {
    keepFloatingInWorkArea()
    workbench.tick()
    publish()
  })
  app.on('second-instance', showMain)
  app.on('activate', showMain)
  app.on('window-all-closed', () => {})
  app.on('before-quit', (event) => {
    if (isClosing()) return
    if (saveBeforeQuit()) {
      closing = true
      return
    }
    event.preventDefault()
    const choice = dialog.showMessageBoxSync({
      title: appName,
      type: 'warning',
      message: '当前计时或最新更改尚未保存。',
      detail: '返回工作台可以重试保存。',
      buttons: ['返回工作台', '退出应用'],
      defaultId: 0,
      cancelId: 0
    })
    if (choice === 1) {
      closing = true
      setImmediate(() => app.quit())
    } else {
      showMain()
      publish()
    }
  })
  app.on('will-quit', () => {
    clearInterval(ticker)
    clearTimeout(moveSave)
    tray?.destroy()
    tray = null
  })
  void updates.check()
}
