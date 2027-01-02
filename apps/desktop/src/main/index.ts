import { join } from 'path'
import { app, BrowserWindow, crashReporter, dialog, Tray } from 'electron'
import { is, optimizer } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { createDevhubCore, type DevhubCore } from './core/devhub-core'
import { detectPreviousAbnormalExit, registerProcessDiagnostics } from './diagnostics'
import { registerIpcHandlers } from './ipc'
import { createRotatingFileLogger, installConsoleBridge } from './main-logger'
import { registerUpdater } from './updater'
import { createMainWindow } from './window'
import { registerWindowControls } from './window-controls'
import { createTray } from './tray'
import { subscribeSystemNotifications } from './system-notifications'
import { acquireSingleInstanceLock } from './single-instance'
import { createElectronCredentialVault } from './repository-token-vault'

let mainWindow: BrowserWindow | null = null
// Module-level reference keeps the tray icon from being garbage-collected.
let tray: Tray | null = null
let isQuitting = false
let core: DevhubCore | null = null
// From settings; read synchronously when the window closes.
let closeAction: 'tray' | 'quit' = 'tray'
let disposed = false
let quitPending = false
const disposeTimeoutMs = 10_000

function showMainWindow(): void {
  // A second launch can arrive after the lock is acquired but before Electron is ready.
  // The normal ready path below will show the initial window for that early request.
  if (!app.isReady()) return
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow(() => !isQuitting && closeAction === 'tray')
    return
  }
  if (process.env.DEVHUB_E2E_HEADLESS === '1') return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// `pnpm dev` would otherwise share userData (and the single-instance lock) with an installed
// DevHub, so the dev build quits immediately and Chromium fails to open its locked caches.
// An explicit --user-data-dir (e.g. from E2E) still wins.
if (is.dev && !app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', `${app.getPath('userData')}-dev`)
}

// Only one DevHub may own the managed processes at a time. On Linux, recover a lock whose
// recorded owner is provably dead; Chromium can otherwise leave desktop launches silent.
const singleInstance = acquireSingleInstanceLock({
  app,
  platform: process.platform,
  userData: app.getPath('userData')
})
if (singleInstance.status !== 'primary') {
  if (singleInstance.status === 'failed') {
    console.error('[startup] single-instance lock recovery failed:', singleInstance.message)
    dialog.showErrorBox(
      'DevHub 无法启动',
      `${singleInstance.message}\n\n请确认没有其他 DevHub 实例后重试。`
    )
  }
  app.quit()
} else {
  if (singleInstance.recoveredStaleLock) {
    console.warn('[startup] recovered a stale Linux single-instance lock')
  }
  const userData = app.getPath('userData')
  const logger = createRotatingFileLogger({ logDir: join(userData, 'logs') })
  installConsoleBridge(logger)
  try {
    crashReporter.start({ uploadToServer: false })
  } catch (error) {
    logger.warn('[diagnostics] crashReporter.start failed', error)
  }
  logger.info(
    `[startup] DevHub v${app.getVersion()} platform=${process.platform} pid=${process.pid} log=${logger.filePath}`
  )
  const disposeDiagnostics = registerProcessDiagnostics({
    app,
    logger,
    isQuitting: () => isQuitting,
    getRuntimeStats: () =>
      core?.diagnostics() ?? { activeRuns: 0, ptyCount: 0, eventListeners: 0, sseClients: 0 }
  })
  app.on('second-instance', showMainWindow)

  app.whenReady().then(() => {
    // Use the real appId on Windows even in dev: @electron-toolkit/utils swaps in process.execPath
    // when !isPackaged, which has no Start Menu shortcut, so Windows silently drops toast notices.
    if (process.platform === 'win32') app.setAppUserModelId('com.devhub.desktop')
    // Packaged builds use build/icon.icns; in dev the Dock would otherwise show Electron's icon.
    if (is.dev) app.dock?.setIcon(icon)
    app.on('browser-window-created', (_, window) => optimizer.watchWindowShortcuts(window))

    // Detect before createDevhubCore normalizes `running` records to `interrupted`.
    const previousExit = detectPreviousAbnormalExit({
      userData,
      crashDumpsDir: app.getPath('crashDumps')
    })
    if (previousExit.abnormal) {
      logger.warn(
        `[diagnostics] previous session ended abnormally: ${previousExit.reasons.join('; ')}${previousExit.latestMinidump ? ` minidump=${previousExit.latestMinidump}` : ''}`
      )
    }

    core = createDevhubCore({
      version: app.getVersion(),
      platform: process.platform,
      dataDir: userData,
      credentialVault: createElectronCredentialVault(),
      // Built next to the main bundle by `build:web` (out/web; inside app.asar when packaged).
      webRoot: join(__dirname, '../web')
    })
    registerIpcHandlers(core)
    registerUpdater(async () => {
      if (!core) return
      await core.dispose('update')
      disposed = true
    })
    registerWindowControls()
    core.getSettings().then(
      (settings) => (closeAction = settings.closeAction),
      () => undefined
    )
    core.subscribe((event) => {
      if (event.type === 'settings-updated') closeAction = event.settings.closeAction
    })
    // Blocked starts are notified on the machine that runs them, from the core event (ADR 0040).
    subscribeSystemNotifications(core.subscribe, showMainWindow)

    tray = createTray({ show: showMainWindow, quit: () => app.quit() })
    showMainWindow()
  })

  app.on('before-quit', (event) => {
    if (!core || disposed) {
      disposeDiagnostics()
      tray?.destroy()
      return
    }
    event.preventDefault()
    if (quitPending) return
    quitPending = true
    isQuitting = true
    const timeout = setTimeout(() => {
      void core
        ?.canForceQuit()
        .then((safe) => {
          if (!safe || !quitPending || disposed) return
          console.warn('[quit] stopping runs timed out; no protected ports configured')
          disposed = true
          setImmediate(() => app.quit())
        })
        .catch((error: unknown) => console.error('[quit] could not verify protection:', error))
    }, disposeTimeoutMs)
    void core.dispose('quit').then(
      () => {
        clearTimeout(timeout)
        disposed = true
        setImmediate(() => app.quit())
      },
      (error: unknown) => {
        clearTimeout(timeout)
        if (disposed) return
        quitPending = false
        isQuitting = false
        console.error('[quit] failed to stop runs', error)
        showMainWindow()
        void dialog
          .showMessageBox({
            type: 'warning',
            title: '无法退出 DevHub',
            message: '受保护的端口或停止错误阻止了退出。',
            detail: error instanceof Error ? error.message : String(error)
          })
          .catch((dialogError: unknown) =>
            console.error('[quit] could not show error:', dialogError)
          )
      }
    )
  })

  // With "keep in tray" the window only hides, so this fires only for "quit on close".
  app.on('window-all-closed', () => {
    if (closeAction === 'quit') app.quit()
  })
}
