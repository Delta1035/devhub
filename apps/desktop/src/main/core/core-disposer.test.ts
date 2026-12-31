import { expect, it, vi } from 'vitest'
import { defaultSettings, type Run } from '@devhub/shared'
import { createCoreDisposer } from './core-disposer'
import { createPortProtectionCoordinator } from './ports/port-protection-coordinator'

it('refuses protected update before disposal and allows quit after protection is removed', async () => {
  let protectedPort = true
  const protection = createPortProtectionCoordinator(async () => {
    if (protectedPort) throw new Error('受保护端口 8080')
  })
  const run: Run = {
    id: 'r',
    projectId: 'p',
    kind: 'script',
    scriptId: 's',
    title: 'task',
    command: 'node',
    status: 'running',
    pid: 42,
    exitCode: null,
    stopped: false,
    startedAt: '2026-01-01T00:00:00.000Z'
  }
  const freeze = vi.fn(async () => undefined)
  const thaw = vi.fn(async () => undefined)
  const disposeRuns = vi.fn(async () => undefined)
  const disposeRemote = vi.fn(async () => undefined)
  const disposer = createCoreDisposer({
    protection,
    getSettings: async () => ({ ...defaultSettings, protectedPorts: protectedPort ? [8080] : [] }),
    runs: { list: () => [run], dispose: disposeRuns },
    recovery: { freeze, thaw },
    remote: { dispose: disposeRemote },
    promptGit: {},
    schedules: { dispose: async () => undefined },
    groups: { dispose: () => undefined },
    health: { dispose: () => undefined },
    history: { flush: async () => undefined },
    workspaces: { flush: async () => undefined }
  })
  await expect(disposer.dispose('update')).rejects.toThrow('受保护端口 8080')
  expect(freeze).not.toHaveBeenCalled()
  expect(disposeRuns).not.toHaveBeenCalled()
  expect(disposeRemote).not.toHaveBeenCalled()
  expect(disposer.isShuttingDown()).toBe(false)
  expect(await disposer.canForceQuit()).toBe(false)
  protectedPort = false
  await expect(disposer.dispose()).resolves.toBeUndefined()
  expect(freeze).toHaveBeenCalledOnce()
  expect(disposeRuns).toHaveBeenCalledOnce()
  expect(disposeRemote).toHaveBeenCalledOnce()
})

it('thaws recovery and permits retry when a protected stop fails after preflight', async () => {
  const protection = createPortProtectionCoordinator(async () => undefined)
  const freeze = vi.fn(async () => undefined)
  const thaw = vi.fn(async () => undefined)
  const disposeRuns = vi
    .fn(async () => undefined)
    .mockRejectedValueOnce(new Error('受保护端口 8080'))
  const remoteDispose = vi.fn(async () => undefined)
  const disposer = createCoreDisposer({
    protection,
    getSettings: async () => ({ ...defaultSettings, protectedPorts: [8080] }),
    runs: { list: () => [], dispose: disposeRuns },
    recovery: { freeze, thaw },
    remote: { dispose: remoteDispose },
    promptGit: {},
    schedules: { dispose: async () => undefined },
    groups: { dispose: () => undefined },
    health: { dispose: () => undefined },
    history: { flush: async () => undefined },
    workspaces: { flush: async () => undefined }
  })
  await expect(disposer.dispose()).rejects.toThrow('受保护端口')
  expect(thaw).toHaveBeenCalledOnce()
  expect(remoteDispose).not.toHaveBeenCalled()
  expect(disposer.isShuttingDown()).toBe(false)
  await expect(disposer.dispose()).resolves.toBeUndefined()
  expect(disposeRuns).toHaveBeenCalledTimes(2)
})

it.each(['git', 'shell'] as const)(
  'checks %s helper processes before closing the application',
  async (kind) => {
    const check = vi.fn(async (pid: number) => {
      if (pid === 77) throw new Error('受保护端口 8080')
    })
    const protection = createPortProtectionCoordinator(check)
    const disposeRuns = vi.fn(async () => undefined)
    const disposer = createCoreDisposer({
      protection,
      getSettings: async () => ({ ...defaultSettings, protectedPorts: [8080] }),
      runs: { list: () => [], dispose: disposeRuns },
      recovery: { freeze: async () => undefined, thaw: async () => undefined },
      remote: { dispose: async () => undefined },
      promptGit: { activePids: () => (kind === 'git' ? [77] : []) },
      auxiliaryPids: () => (kind === 'shell' ? [77] : []),
      schedules: { dispose: async () => undefined },
      groups: { dispose: () => undefined },
      health: { dispose: () => undefined },
      history: { flush: async () => undefined },
      workspaces: { flush: async () => undefined }
    })
    await expect(disposer.dispose()).rejects.toThrow('受保护端口')
    expect(check).toHaveBeenCalledWith(77, true)
    expect(disposeRuns).not.toHaveBeenCalled()
  }
)
