import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ResolvedEnv } from '@devhub/shared'
import { createHarness, type TestHarness } from './fixtures'
import { essentialEnv, scriptEnv } from '../script-env'

const project = (inherit: boolean, values: Record<string, string>): ResolvedEnv => ({
  inherit,
  values
})

describe('scriptEnv', () => {
  it('adds project and script variables, the script winning', () => {
    expect(
      scriptEnv({ PATH: '/bin', HOME: '/me' }, 'linux', project(true, { A: '1', B: 'p' }), {
        B: 's'
      })
    ).toEqual({ PATH: '/bin', HOME: '/me', A: '1', B: 's' })
  })

  it('keeps only what a program needs to start when the project does not inherit', () => {
    const base = { PATH: '/bin', HOME: '/me', LANG: 'C', SECRET: 'x', SHELL: '/bin/zsh' }
    expect(essentialEnv(base, 'linux')).toEqual({
      PATH: '/bin',
      HOME: '/me',
      LANG: 'C',
      SHELL: '/bin/zsh'
    })
    expect(scriptEnv(base, 'linux', project(false, { A: '1' }), undefined)).toEqual({
      PATH: '/bin',
      HOME: '/me',
      LANG: 'C',
      SHELL: '/bin/zsh',
      A: '1'
    })
  })

  it('replaces a system variable instead of duplicating it, case-insensitively on Windows', () => {
    const base = { Path: 'C:\\Windows', SystemRoot: 'C:\\Windows', OTHER: 'x' }
    expect(scriptEnv(base, 'win32', project(true, { PATH: 'C:\\tools' }), undefined)).toEqual({
      SystemRoot: 'C:\\Windows',
      OTHER: 'x',
      PATH: 'C:\\tools'
    })
    expect(scriptEnv(base, 'win32', project(false, {}), { SYSTEMROOT: 'D:' })).toEqual({
      Path: 'C:\\Windows',
      SYSTEMROOT: 'D:'
    })
    // On Linux names are case-sensitive: Path and PATH are different variables.
    expect(scriptEnv({ Path: 'a' }, 'linux', project(true, { PATH: 'b' }), undefined)).toEqual({
      Path: 'a',
      PATH: 'b'
    })
  })
})

describe('createRunManager with project settings', () => {
  let harness: TestHarness
  let ptys: TestHarness['ptys']
  let spawned: TestHarness['spawned']
  let killer: TestHarness['killer']

  beforeEach(() => {
    vi.useFakeTimers()
    harness = createHarness()
    ptys = harness.ptys
    spawned = harness.spawned
    killer = harness.killer
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('env', () => {
    it('starts with the launch environment when the project sets nothing', async () => {
      await harness.makeManager().start('p1', 'npm:dev')
      expect(spawned[0]?.env).toEqual({ PATH: '/bin' })
    })

    it('adds the project variables to every script of the project', async () => {
      harness.resolved.env = project(true, { NODE_ENV: 'test' })
      await harness.makeManager().start('p1', 'npm:dev')
      expect(spawned[0]?.env).toEqual({ PATH: '/bin', NODE_ENV: 'test' })
    })

    it('leaves the system environment out when the project does not inherit it', async () => {
      harness.resolved.env = project(false, { NODE_ENV: 'test' })
      await harness.makeManager().start('p1', 'npm:dev')
      expect(spawned[0]?.env).toEqual({ PATH: '/bin', NODE_ENV: 'test' })
    })

    it('reads the settings again at every start', async () => {
      const manager = harness.makeManager()
      harness.resolved.env = project(true, { A: '1' })
      await manager.start('p1', 'npm:dev')
      harness.resolved.env = project(true, { A: '2' })
      await manager.start('p1', 'npm:api')
      expect(spawned.map((spawn) => spawn.env.A)).toEqual(['1', '2'])
    })
  })

  describe('behavior.checkPorts', () => {
    const taken = async () => [{ port: 5173, pid: 7, processName: 'other' }]

    it('checks ports by default', async () => {
      const portConflicts = vi.fn(taken)
      await expect(
        harness.makeManager({ portConflicts }).start('p1', 'npm:dev')
      ).rejects.toMatchObject({ code: 'PORT_IN_USE' })
      expect(spawned).toEqual([])
    })

    it('starts without looking at the ports when the resolved behaviour turns the check off', async () => {
      harness.resolved.behavior = { checkPorts: false, duplicate: 'error' }
      const portConflicts = vi.fn(taken)
      const releasePorts = vi.fn(async () => undefined)
      const run = await harness.makeManager({ portConflicts, releasePorts }).start('p1', 'npm:dev')
      expect(run.status).toBe('running')
      expect(portConflicts).not.toHaveBeenCalled()
      expect(releasePorts).not.toHaveBeenCalled()
    })
  })

  describe('behavior.duplicate', () => {
    /** Starts `npm:dev` twice; the second start's error is returned instead of thrown. */
    const startTwice = async (): Promise<{ again: unknown; error: unknown }> => {
      const manager = harness.makeManager()
      await manager.start('p1', 'npm:dev')
      try {
        return { again: await manager.start('p1', 'npm:dev'), error: undefined }
      } catch (caught) {
        return { again: undefined, error: caught }
      }
    }

    it('refuses by default', async () => {
      const { again, error } = await startTwice()
      expect(again).toBeUndefined()
      expect(error).toMatchObject({ code: 'SCRIPT_ALREADY_RUNNING' })
      expect(spawned).toHaveLength(1)
    })

    it('keeps the running process and reports it', async () => {
      harness.resolved.behavior = { checkPorts: true, duplicate: 'reuse' }
      const { again, error } = await startTwice()
      expect(error).toBeUndefined()
      expect(again).toMatchObject({ id: 'run-1', status: 'running' })
      expect(spawned).toHaveLength(1)
      expect(killer.interrupt).not.toHaveBeenCalled()
    })

    it('stops the running process first, then starts a new one', async () => {
      harness.resolved.behavior = { checkPorts: true, duplicate: 'restart' }
      const manager = harness.makeManager()
      const first = await manager.start('p1', 'npm:dev')
      const second = manager.start('p1', 'npm:dev')
      await vi.advanceTimersByTimeAsync(0)
      expect(killer.interrupt).toHaveBeenCalledWith(ptys[0])
      ptys[0]?.emitExit(0)
      const run = await second
      expect(run.id).not.toBe(first.id)
      expect(run.status).toBe('running')
      expect(manager.list()).toEqual([run])
      expect(spawned).toHaveLength(2)
    })
  })
})
