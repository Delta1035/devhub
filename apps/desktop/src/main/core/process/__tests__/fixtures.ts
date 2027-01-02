import { vi, type Mock } from 'vitest'
import {
  DevhubError,
  defaultResolvedEnv,
  defaultSettings,
  startBehaviorOf,
  type Project,
  type ResolvedEnv,
  type StartBehavior,
  type Script,
  type DevhubEvent
} from '@devhub/shared'
import type { ShellLocator, ShellSpec } from '../../shells/shell-locator'
import type { ProcessKiller } from '../process-killer'
import type { PtyProcess, PtySpawnOptions } from '../pty'
import { createRunManager, type RunManager, type RunManagerDeps } from '../run-manager'

/** Test doubles shared by the run manager unit tests. */
export class FakePty implements PtyProcess {
  written: string[] = []
  sizes: [number, number][] = []
  private dataListeners: ((data: string) => void)[] = []
  private exitListeners: ((exitCode: number) => void)[] = []

  constructor(readonly pid: number) {}

  onData(listener: (data: string) => void): void {
    this.dataListeners.push(listener)
  }
  onExit(listener: (exitCode: number) => void): void {
    this.exitListeners.push(listener)
  }
  write(data: string): void {
    this.written.push(data)
  }
  resize(cols: number, rows: number): void {
    this.sizes.push([cols, rows])
  }
  emitData(data: string): void {
    for (const listener of this.dataListeners) listener(data)
  }
  emitExit(exitCode: number): void {
    for (const listener of this.exitListeners) listener(exitCode)
  }
}

export const project: Project = {
  id: 'p1',
  name: 'web',
  path: '/repo',
  addedAt: '2026-10-02T00:00:00.000Z'
}

const scriptsById: Record<string, Script> = {
  'npm:dev': { id: 'npm:dev', name: 'dev', source: 'npm', command: 'pnpm run dev' },
  'npm:api': { id: 'npm:api', name: 'api', source: 'npm', command: 'pnpm run api', cwd: 'server' },
  'npm:worker': { id: 'npm:worker', name: 'worker', source: 'npm', command: 'pnpm run worker' }
}

/** Installed shells the fake machine reports, in preference order. */
export const installedShells: ShellSpec[] = [
  { id: 'bash', name: 'bash', file: '/bin/bash', args: ['-l'], env: {} },
  { id: 'zsh', name: 'zsh', file: '/usr/bin/zsh', args: ['-l'], env: { ZDOTDIR: '/z' } }
]

export interface TestHarness {
  ptys: FakePty[]
  spawned: PtySpawnOptions[]
  events: DevhubEvent[]
  killer: {
    interrupt: Mock<ProcessKiller['interrupt']>
    hangup: Mock<ProcessKiller['hangup']>
    forceKill: Mock<ProcessKiller['forceKill']>
    sweep: Mock<ProcessKiller['sweep']>
  }
  prepareShell: Mock<ShellLocator['prepare']>
  makeManager(overrides?: Partial<RunManagerDeps>): RunManager
  /** What every `find` reports besides the project and script; change it to test what a start follows. */
  resolved: { env: ResolvedEnv; behavior: StartBehavior }
}

/** Call in beforeEach (with fake timers) to get a fresh manager factory and recorders. */
export function createHarness(): TestHarness {
  let nextPid = 100
  let nextId = 0
  const harness: TestHarness = {
    ptys: [],
    spawned: [],
    events: [],
    resolved: { env: defaultResolvedEnv(), behavior: startBehaviorOf(defaultSettings) },
    prepareShell: vi.fn<ShellLocator['prepare']>(async () => undefined),
    killer: {
      interrupt: vi.fn<ProcessKiller['interrupt']>(),
      hangup: vi.fn<ProcessKiller['hangup']>(async () => undefined),
      forceKill: vi.fn<ProcessKiller['forceKill']>(async () => undefined),
      sweep: vi.fn<ProcessKiller['sweep']>(async () => undefined)
    },
    makeManager: (overrides = {}) =>
      createRunManager({
        scripts: {
          async find(projectId, scriptId) {
            const script = typeof scriptId === 'string' ? scriptsById[scriptId] : undefined
            if (projectId !== 'p1' || !script) throw new DevhubError('SCRIPT_NOT_FOUND', 'nope')
            return { project, script, ...harness.resolved }
          }
        },
        projects: {
          async get(projectId) {
            if (projectId !== 'p1') throw new DevhubError('PROJECT_NOT_FOUND', 'nope')
            return project
          }
        },
        shells: { list: async () => installedShells, prepare: harness.prepareShell },
        isDirectory: async () => true,
        spawn: (options) => {
          harness.spawned.push(options)
          const pty = new FakePty(nextPid++)
          harness.ptys.push(pty)
          return pty
        },
        killer: harness.killer,
        platform: 'linux',
        emit: (event) => harness.events.push(event),
        resolveEnv: async () => ({ PATH: '/bin', EMPTY: undefined }),
        graceMs: 1000,
        forceTimeoutMs: 500,
        outputLimit: 10,
        outputFlushMs: 16,
        now: () => new Date('2026-10-02T12:00:00.000Z'),
        newId: () => `run-${++nextId}`,
        ...overrides
      })
  }
  return harness
}
