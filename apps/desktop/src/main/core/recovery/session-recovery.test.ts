import { mkdtemp, readdir, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Group, GroupRunState, Project, ProjectScripts, Run, ShellInfo } from '@devhub/shared'
import { createJsonStore } from '../storage/json-store'
import {
  createSessionRecovery,
  emptyRecoveryFile,
  recoveryFileSchema,
  type SessionRecovery
} from './session-recovery'

const projectA: Project = {
  id: 'proj-a',
  name: 'web-app',
  path: '/tmp/web-app',
  addedAt: '2026-01-01T00:00:00.000Z'
}

const projectB: Project = {
  id: 'proj-b',
  name: 'api-app',
  path: '/tmp/api-app',
  addedAt: '2026-01-01T00:00:00.000Z'
}

const group1: Group = {
  id: 'grp-1',
  name: '全栈启动',
  mode: 'parallel',
  steps: [
    {
      id: 's1',
      projectId: 'proj-a',
      scriptId: 'npm:dev',
      executionKind: 'persistent',
      continueWhen: { type: 'port', port: 5173, timeoutSeconds: 60 }
    }
  ]
}

const makeScriptRun = (overrides: Partial<Extract<Run, { kind: 'script' }>> = {}): Run => ({
  kind: 'script',
  id: 'run-1',
  projectId: 'proj-a',
  scriptId: 'npm:dev',
  title: 'dev',
  command: 'pnpm dev',
  status: 'running',
  pid: 1001,
  exitCode: null,
  stopped: false,
  startedAt: '2026-01-01T00:00:00.000Z',
  ...overrides
})

const makeShellRun = (overrides: Partial<Extract<Run, { kind: 'shell' }>> = {}): Run => ({
  kind: 'shell',
  id: 'shell-run-1',
  projectId: 'proj-b',
  shellId: 'bash',
  title: '终端 1',
  command: '/bin/bash',
  status: 'running',
  pid: 2001,
  exitCode: null,
  stopped: false,
  startedAt: '2026-01-01T00:00:00.000Z',
  ...overrides
})

describe('createSessionRecovery', () => {
  let dataDir: string
  let filePath: string

  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'devhub-recovery-'))
    filePath = join(dataDir, 'session-recovery.json')
  })

  afterEach(async () => {
    await rm(dataDir, { recursive: true, force: true })
  })

  const setup = (
    options: {
      appVersion?: string
      runs?: Run[]
      projects?: Project[]
      scriptsByProject?: Record<string, ProjectScripts>
      groups?: Group[]
      shells?: ShellInfo[]
      orphanCount?: number
      resolveShellCwds?: (
        runIds: string[],
        options?: { live?: boolean }
      ) => Promise<Map<string, string>>
      isDirectory?: (path: string) => Promise<boolean>
    } = {}
  ) => {
    const runs = options.runs ?? []
    const projects = options.projects ?? [projectA, projectB]
    const scriptsByProject: Record<string, ProjectScripts> = options.scriptsByProject ?? {
      'proj-a': {
        status: 'ok',
        warnings: [],
        scripts: [
          { id: 'npm:dev', name: 'dev', source: 'npm', command: 'pnpm dev' },
          { id: 'npm:worker', name: 'worker', source: 'npm', command: 'pnpm worker' }
        ]
      },
      'proj-b': {
        status: 'ok',
        warnings: [],
        scripts: [{ id: 'npm:api', name: 'api', source: 'npm', command: 'pnpm api' }]
      }
    }
    const groups = options.groups ?? [group1]
    const shells = options.shells ?? [{ id: 'bash', name: 'Bash' }]
    const orphanCount = vi.fn(async () => options.orphanCount ?? 0)
    const killOrphans = vi.fn(async () => undefined)
    const startGroup = vi.fn(async () => undefined)
    const startScript = vi.fn(async () => undefined)
    const startShell = vi.fn(async () => undefined)
    const emit = vi.fn()

    const recovery: SessionRecovery = createSessionRecovery({
      filePath,
      store: createJsonStore({
        filePath,
        schema: recoveryFileSchema,
        fallback: emptyRecoveryFile
      }),
      appVersion: options.appVersion ?? '1.12.2',
      getRuns: () => runs,
      listProjects: async () => projects,
      listScripts: async (projectId) =>
        scriptsByProject[projectId] ?? { status: 'missing', scripts: [], warnings: [] },
      listGroups: async () => groups,
      listShells: async () => shells,
      listOrphanCount: orphanCount,
      killOrphans,
      startGroup,
      startScript,
      startShell,
      resolveShellCwds: options.resolveShellCwds,
      isDirectory: options.isDirectory,
      emit,
      now: () => new Date('2026-12-06T03:00:00.000Z')
    })

    return {
      recovery,
      runs,
      killOrphans,
      startGroup,
      startScript,
      startShell,
      emit
    }
  }

  it('writes no file when nothing ran before clean quit', async () => {
    const { recovery } = setup()
    await expect(recovery.getPrompt()).resolves.toBeNull()
    await recovery.freeze('quit')
    await expect(readdir(dataDir)).resolves.toEqual([])
  })

  it('snapshots active group (deduping its scripts), standalone script, and shell across update', async () => {
    const groupRun = makeScriptRun({ id: 'run-group', projectId: 'proj-a', scriptId: 'npm:dev' })
    const standaloneScript = makeScriptRun({
      id: 'run-worker',
      projectId: 'proj-a',
      scriptId: 'npm:worker',
      title: 'worker',
      command: 'pnpm worker'
    })
    const shellRun = makeShellRun()
    const first = setup({
      appVersion: '1.12.1',
      runs: [groupRun, standaloneScript, shellRun]
    })

    const groupState: GroupRunState = {
      groupId: 'grp-1',
      group: group1,
      status: 'ready',
      steps: [{ stepId: 's1', state: 'ready', runId: 'run-group' }]
    }
    first.recovery.handle({ type: 'group-updated', state: groupState })
    first.recovery.handle({ type: 'run-updated', run: groupRun })
    first.recovery.handle({ type: 'run-updated', run: standaloneScript })
    first.recovery.handle({ type: 'run-updated', run: shellRun })

    await first.recovery.freeze('update')
    // Simulated teardown events after freeze must not clear the frozen snapshot.
    first.runs.forEach((run) => {
      run.status = 'exited'
    })
    first.recovery.handle({ type: 'run-updated', run: groupRun })
    first.recovery.handle({ type: 'run-updated', run: standaloneScript })
    first.recovery.handle({ type: 'run-updated', run: shellRun })
    await first.recovery.freeze('quit')

    const second = setup({ appVersion: '1.12.2' })
    const prompt = await second.recovery.getPrompt()
    expect(prompt).toEqual({
      reason: 'update',
      previousVersion: '1.12.1',
      currentVersion: '1.12.2',
      savedAt: '2026-12-06T03:00:00.000Z',
      orphanCount: 0,
      items: [
        { id: 'group:grp-1', kind: 'group', groupId: 'grp-1', name: '全栈启动' },
        {
          id: 'script:proj-a:npm:worker',
          kind: 'script',
          projectId: 'proj-a',
          projectName: 'web-app',
          scriptId: 'npm:worker',
          title: 'worker',
          command: 'pnpm worker'
        },
        {
          id: 'shell:shell-run-1',
          kind: 'shell',
          projectId: 'proj-b',
          projectName: 'api-app',
          shellId: 'bash',
          title: '终端 1'
        }
      ]
    })
  })

  it('preserves crash snapshot when freeze is never called and kills orphans before restoring', async () => {
    const scriptRun = makeScriptRun()
    const first = setup({ runs: [scriptRun] })
    first.recovery.handle({ type: 'run-updated', run: scriptRun })
    // Wait for async write queue to settle by calling a no-op prompt check.
    await first.recovery.getPrompt()

    const second = setup({ orphanCount: 2 })
    const prompt = await second.recovery.getPrompt()
    expect(prompt?.reason).toBe('crash')
    expect(prompt?.orphanCount).toBe(2)

    const result = await second.recovery.restore()
    expect(result).toEqual({ restoredCount: 1, failed: [] })
    expect(second.killOrphans).toHaveBeenCalledTimes(1)
    expect(second.startScript).toHaveBeenCalledWith('proj-a', 'npm:dev')
    expect(
      second.killOrphans.mock.invocationCallOrder[0]! <
        second.startScript.mock.invocationCallOrder[0]!
    ).toBe(true)
    expect(second.emit).toHaveBeenCalledWith({ type: 'session-recovery-updated' })
    await expect(second.recovery.getPrompt()).resolves.toBeNull()
  })

  it('supports selective restoration, partial failures, and dismiss', async () => {
    const scriptRun = makeScriptRun({ id: 'r1', scriptId: 'npm:dev', title: 'dev' })
    const shellRun = makeShellRun()
    const first = setup({ runs: [scriptRun, shellRun] })
    first.recovery.handle({ type: 'run-updated', run: scriptRun })
    first.recovery.handle({ type: 'run-updated', run: shellRun })
    await first.recovery.freeze('quit')

    const second = setup({ orphanCount: 1 })
    second.startShell.mockRejectedValueOnce(new Error('Shell unavailable'))
    const prompt = await second.recovery.getPrompt()
    expect(prompt?.reason).toBe('restart')
    expect(prompt?.items).toHaveLength(2)

    const result = await second.recovery.restore({
      itemIds: ['shell:shell-run-1']
    })
    expect(result).toEqual({
      restoredCount: 0,
      failed: [{ id: 'shell:shell-run-1', label: 'api-app · 终端 1', message: 'Shell unavailable' }]
    })
    expect(second.startScript).not.toHaveBeenCalled()

    // Dismissing an empty or clean prompt leaves disk clean.
    const third = setup({ runs: [scriptRun] })
    third.recovery.handle({ type: 'run-updated', run: scriptRun })
    await third.recovery.freeze('quit')

    const fourth = setup()
    await fourth.recovery.dismiss()
    await expect(fourth.recovery.getPrompt()).resolves.toBeNull()
    await expect(readdir(dataDir)).resolves.toEqual([])
  })

  it('filters out deleted projects, scripts, groups, and shells', async () => {
    const scriptRun = makeScriptRun()
    const shellRun = makeShellRun()
    const first = setup({ runs: [scriptRun, shellRun] })
    first.recovery.handle({ type: 'run-updated', run: scriptRun })
    first.recovery.handle({ type: 'run-updated', run: shellRun })
    await first.recovery.freeze('quit')

    const second = setup({
      projects: [projectA],
      scriptsByProject: { 'proj-a': { status: 'ok', scripts: [], warnings: [] } }
    })
    await expect(second.recovery.getPrompt()).resolves.toBeNull()
    await expect(readdir(dataDir)).resolves.toEqual([])
  })

  it('skips killing orphans when selection is empty', async () => {
    const scriptRun = makeScriptRun()
    const first = setup({ runs: [scriptRun] })
    first.recovery.handle({ type: 'run-updated', run: scriptRun })
    await first.recovery.freeze('quit')

    const second = setup({ orphanCount: 1 })
    const result = await second.recovery.restore({ itemIds: [] })
    expect(result).toEqual({ restoredCount: 0, failed: [] })
    expect(second.killOrphans).not.toHaveBeenCalled()
    expect(second.startScript).not.toHaveBeenCalled()
  })

  it('captures shell cwd on freeze, restores it when valid, and falls back when missing', async () => {
    const shellRun = makeShellRun({ id: 'shell-cd-1' })
    const first = setup({
      runs: [shellRun],
      resolveShellCwds: async (runIds, opts) =>
        opts?.live && runIds.includes('shell-cd-1')
          ? new Map([['shell-cd-1', '/tmp/cd-target']])
          : new Map()
    })
    first.recovery.handle({ type: 'run-updated', run: shellRun })
    await first.recovery.freeze('quit')

    const second = setup({
      isDirectory: async (target) => target === '/tmp/cd-target'
    })
    const prompt = await second.recovery.getPrompt()
    expect(prompt?.items).toEqual([
      expect.objectContaining({
        id: 'shell:shell-cd-1',
        kind: 'shell',
        cwd: '/tmp/cd-target'
      })
    ])
    await second.recovery.restore()
    expect(second.startShell).toHaveBeenCalledWith('proj-b', 'bash', { cwd: '/tmp/cd-target' })

    // Re-save and simulate the target directory having been deleted before restore.
    const third = setup({
      runs: [shellRun],
      resolveShellCwds: async () => new Map([['shell-cd-1', '/tmp/deleted-target']])
    })
    third.recovery.handle({ type: 'run-updated', run: shellRun })
    await third.recovery.freeze('quit')

    const fourth = setup({
      isDirectory: async () => false
    })
    const fallbackPrompt = await fourth.recovery.getPrompt()
    expect(fallbackPrompt?.items).toEqual([
      {
        id: 'shell:shell-cd-1',
        kind: 'shell',
        projectId: 'proj-b',
        projectName: 'api-app',
        shellId: 'bash',
        title: '终端 1'
      }
    ])
    await fourth.recovery.restore()
    expect(fourth.startShell).toHaveBeenCalledWith('proj-b', 'bash', undefined)
  })
})
