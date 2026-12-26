import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shellChannel } from '@devhub/shared'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, () => Promise<unknown>>(),
  listeners: new Map<string, (info: unknown) => void>(),
  quitAndInstall: vi.fn(),
  checkForUpdates: vi.fn(async () => undefined),
  downloadUpdate: vi.fn(async () => undefined),
  autoUpdater: {
    logger: null as null | {
      info: (m?: unknown) => void
      warn: (m?: unknown) => void
      error: (m?: unknown) => void
      debug: (m?: unknown) => void
    },
    autoDownload: false,
    autoInstallOnAppQuit: false,
    on: (event: string, listener: (info: unknown) => void) => mocks.listeners.set(event, listener),
    quitAndInstall: () => mocks.quitAndInstall(),
    checkForUpdates: () => mocks.checkForUpdates(),
    downloadUpdate: () => mocks.downloadUpdate()
  }
}))

vi.mock('electron', () => ({
  app: { isPackaged: true },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: {
    handle: (channel: string, handler: () => Promise<unknown>) =>
      mocks.handlers.set(channel, handler)
  }
}))

vi.mock('electron-updater', () => ({
  autoUpdater: mocks.autoUpdater
}))

import { registerUpdater } from './updater'

const install = () => mocks.handlers.get(shellChannel.installUpdate)!()
const ready = () => mocks.listeners.get('update-downloaded')!({ version: '0.2.0' })

describe('update installation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubEnv('APPIMAGE', '/tmp/devhub.AppImage')
    mocks.handlers.clear()
    mocks.listeners.clear()
    mocks.quitAndInstall.mockReset()
    mocks.checkForUpdates.mockClear()
    mocks.downloadUpdate.mockClear()
    mocks.autoUpdater.logger = null
  })

  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it('waits for managed processes to stop before installing, even with repeated requests', async () => {
    let finishStopping = () => {}
    const stopRuns = vi.fn(() => new Promise<void>((resolve) => (finishStopping = resolve)))
    registerUpdater(stopRuns)
    ready()

    const pending = install()
    await install()
    expect(stopRuns).toHaveBeenCalledTimes(1)
    expect(mocks.quitAndInstall).not.toHaveBeenCalled()

    finishStopping()
    expect(await pending).toEqual({ ok: true, value: undefined })
    await install()
    expect(stopRuns).toHaveBeenCalledTimes(1)
    expect(mocks.quitAndInstall).toHaveBeenCalledTimes(1)
  })

  it('does not install when stopping managed processes fails', async () => {
    registerUpdater(async () => {
      throw new Error('Unable to stop managed processes')
    })
    ready()

    expect(await install()).toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'Unable to stop managed processes' }
    })
    expect(mocks.quitAndInstall).not.toHaveBeenCalled()
    expect(await mocks.handlers.get(shellChannel.getUpdateStatus)!()).toEqual({
      ok: true,
      value: {
        state: 'error',
        phase: 'install',
        version: '0.2.0',
        message: 'Unable to stop managed processes'
      }
    })
  })

  it('does not stop processes or install before an update has downloaded', async () => {
    const stopRuns = vi.fn(async () => {})
    registerUpdater(stopRuns)
    await install()
    expect(stopRuns).not.toHaveBeenCalled()
    expect(mocks.quitAndInstall).not.toHaveBeenCalled()
  })

  it('captures updater stderr on install failure and allows retrying install directly', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const stopRuns = vi.fn(async () => {})
    mocks.quitAndInstall.mockImplementationOnce(() => {
      mocks.autoUpdater.logger?.error('Error getting authority')
      mocks.listeners.get('error')!(new Error('Command pkexec exited with code 127'))
    })
    registerUpdater(stopRuns)
    ready()

    await install()
    expect(await mocks.handlers.get(shellChannel.getUpdateStatus)!()).toEqual({
      ok: true,
      value: {
        state: 'error',
        phase: 'install',
        version: '0.2.0',
        message: 'Command pkexec exited with code 127（Error getting authority）'
      }
    })

    // Retrying install works directly from the install error state without re-downloading.
    await install()
    expect(mocks.quitAndInstall).toHaveBeenCalledTimes(2)
    errorSpy.mockRestore()
  })

  it('tags download failures with the download phase', async () => {
    const stopRuns = vi.fn(async () => {})
    mocks.downloadUpdate.mockImplementationOnce(async () => {
      mocks.listeners.get('error')!(new Error('ENOSPC: no space left'))
    })
    registerUpdater(stopRuns)

    await mocks.handlers.get(shellChannel.downloadUpdate)!()
    expect(await mocks.handlers.get(shellChannel.getUpdateStatus)!()).toEqual({
      ok: true,
      value: {
        state: 'error',
        phase: 'download',
        message: 'ENOSPC: no space left'
      }
    })
  })
})
