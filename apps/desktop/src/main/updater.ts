import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import { autoUpdater } from 'electron-updater'
import {
  shellChannel,
  type IpcResult,
  type UpdateErrorPhase,
  type UpdateStatus
} from '@devhub/shared'
import {
  createUpdaterLogger,
  installFailureHint,
  nextUpdateStatus,
  updateSupport,
  type UpdaterEvent
} from './update-status'

// Checked shortly after start (not during it) and then a few times a day.
const firstCheckDelayMs = 15_000
const checkIntervalMs = 6 * 60 * 60 * 1000

function installedPackageType(): string | undefined {
  try {
    return readFileSync(join(process.resourcesPath, 'package-type'), 'utf8').trim()
  } catch {
    return undefined
  }
}

/**
 * Self-update from GitHub Releases (ADR 0009). Never downloads or installs on its own: the
 * user sees "new version" and chooses to download, then to restart.
 */
export function registerUpdater(stopRuns: () => Promise<void>): void {
  const packageType =
    process.platform === 'linux' && app.isPackaged ? installedPackageType() : undefined
  const unsupported = updateSupport({
    isPackaged: app.isPackaged,
    platform: process.platform,
    appImage: process.env.APPIMAGE,
    packageType
  })
  let status: UpdateStatus = unsupported
    ? { state: 'unsupported', reason: unsupported }
    : { state: 'idle' }

  const publish = (next: UpdateStatus): void => {
    status = next
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed())
        window.webContents.send(shellChannel.updateStatus, status)
    }
  }
  const apply = (event: UpdaterEvent): void => publish(nextUpdateStatus(status, event))

  const handle = (channel: string, run: () => Promise<unknown>): void => {
    ipcMain.handle(channel, async (): Promise<IpcResult<unknown>> => {
      try {
        return { ok: true, value: await run() }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return { ok: false, error: { code: 'INTERNAL', message } }
      }
    })
  }

  handle(shellChannel.getUpdateStatus, async () => status)

  if (unsupported) {
    for (const channel of [
      shellChannel.checkForUpdates,
      shellChannel.downloadUpdate,
      shellChannel.installUpdate
    ]) {
      handle(channel, async () => undefined)
    }
    return
  }

  const logger = createUpdaterLogger()
  autoUpdater.logger = logger
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  let installing = false
  let activePhase: UpdateErrorPhase = 'check'
  let readyVersion: string | undefined

  const emitError = (error: unknown): void => {
    const phase = activePhase
    const stderr = logger.recentErrors()
    const hint =
      phase === 'install'
        ? installFailureHint({
            platform: process.platform,
            packageType,
            version: readyVersion
          })
        : undefined
    logger.clearErrors()
    apply({ type: 'error', error, phase, stderr, hint })
  }

  autoUpdater.on('checking-for-update', () => apply({ type: 'checking' }))
  autoUpdater.on('update-available', (info) => apply({ type: 'available', version: info.version }))
  autoUpdater.on('update-not-available', () => apply({ type: 'not-available' }))
  autoUpdater.on('download-progress', (progress) =>
    apply({ type: 'progress', percent: progress.percent })
  )
  autoUpdater.on('update-downloaded', (info) => {
    readyVersion = info.version
    apply({ type: 'downloaded', version: info.version })
  })
  autoUpdater.on('error', (error) => {
    installing = false
    emitError(error)
  })

  // Failures are reported through the 'error' event, so the promises are only awaited to settle.
  const check = (): Promise<void> => {
    activePhase = 'check'
    logger.clearErrors()
    return autoUpdater.checkForUpdates().then(
      () => undefined,
      () => undefined
    )
  }

  handle(shellChannel.checkForUpdates, check)
  handle(shellChannel.downloadUpdate, () => {
    activePhase = 'download'
    logger.clearErrors()
    return autoUpdater.downloadUpdate().then(
      () => undefined,
      () => undefined
    )
  })
  // electron-updater starts the installer before app.quit emits before-quit.
  // Finish stopping managed processes before allowing it to replace the app.
  handle(shellChannel.installUpdate, async () => {
    const canInstall =
      status.state === 'downloaded' ||
      (status.state === 'error' && status.phase === 'install' && Boolean(status.version))
    if (installing || !canInstall) return
    installing = true
    activePhase = 'install'
    logger.clearErrors()
    try {
      await stopRuns()
      autoUpdater.quitAndInstall()
    } catch (error) {
      installing = false
      emitError(error)
      throw error
    }
  })

  setTimeout(() => void check(), firstCheckDelayMs)
  setInterval(() => void check(), checkIntervalMs).unref()
}
