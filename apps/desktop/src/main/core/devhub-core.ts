import { join } from 'path'
import type { DevhubApi, DevhubEvents } from '@devhub/shared'
import { createJsonStore } from './storage/json-store'
import {
  createProjectService,
  emptyProjectsFile,
  projectsFileSchema
} from './projects/project-service'
import { createProjectConfigService } from './projects/project-config-service'
import { createDefaultDetectors } from './detectors/detect-scripts'
import { launchDetached } from './editors/editor-launch'
import { readRegistryKey, runInLoginShell } from './env/env-readers'
import { createLaunchEnvResolver } from './env/launch-env'
import { createEditorService } from './editors/editor-service'
import { createEditorLocator } from './editors/editor-locator'
import { isDirectory } from './fs/is-directory'
import { isFile } from './fs/is-file'
import { systemDeps, writeFileEnsuringDir } from './fs/system-deps'
import { createHealthMonitor } from './health/health-monitor'
import { createRunHistory, emptyRunHistoryFile, runHistoryFileSchema } from './history/run-history'
import { createHistoryLogStore } from './history/history-log-store'
import { healthTargetOf } from './health/health-target'
import { checkHttpOk, checkLocalHttp } from './net/http-check'
import { checkLocalPort } from './net/local-port'
import { createPortGuard } from './ports/port-guard'
import { createPortOwnerFinder } from './ports/port-owner'
import { createPortReleaser } from './ports/port-releaser'
import {
  createGroupHistory,
  emptyGroupHistoryFile,
  groupHistoryFileSchema
} from './groups/group-history'
import { createGroupRunner } from './groups/group-runner'
import { createGroupService, emptyGroupsFile, groupsFileSchema } from './groups/group-service'
import { createScheduleTargetExecutor } from './schedules/schedule-executor'
import {
  createScheduleService,
  emptySchedulesFile,
  schedulesFileSchema
} from './schedules/schedule-service'
import { createEventBus } from './events/event-bus'
import { createIdentityReader } from './process/process-identity'
import { createProcessKiller } from './process/process-killer'
import { nodePtySpawner } from './process/pty'
import { createRunManager } from './process/run-manager'
import { createRunRegistry, emptyRunsFile, runsFileSchema } from './process/run-registry'
import {
  createSessionRecovery,
  emptyRecoveryFile,
  recoveryFileSchema
} from './recovery/session-recovery'
import { createCoreRemoteHost } from './remote/core-remote'
import { createScriptService } from './scripts/script-service'
import {
  createSettingsService,
  emptySettingsFile,
  settingsFileSchema
} from './settings/settings-service'
import { withCustomShells } from './shells/custom-shells'
import { createGroupApi } from './api/group-api'
import { createLocalApi } from './api/local-api'
import { createPortConflictApi } from './api/port-conflict-api'
import { createRepositoryApi } from './api/repository-api'
import { createRepositoryService } from './repositories/repository-service'
import { createRepositoryStateStore } from './repositories/repository-store'
import { createPromptApi } from './api/prompt-api'
import { createMcpApi } from './api/mcp-api'
import { createSkillApi } from './api/skill-api'
import { createPromptGitRunner } from './prompts/prompt-git-runner'
import { withPreferredShell } from './shells/prefer-shell'
import { createShellLocator } from './shells/shell-locator'
import { createTerminalLocator } from './terminals/terminal-locator'
import { createSystemTerminalService } from './terminals/terminal-service'
import { scanWorkspace } from './workspaces/workspace-scanner'
import type { CredentialVault } from './repositories/types'
import {
  createWorkspaceService,
  emptyWorkspacesFile,
  workspacesFileSchema
} from './workspaces/workspace-service'

export interface CoreEnvironment {
  version: string
  platform: NodeJS.Platform
  /** Directory for DevHub's own persistent data. */
  dataDir: string
  /** The built web app the remote server serves to phones; omitted when there is none. */
  webRoot?: string
  credentialVault?: CredentialVault
}

export interface CoreRuntimeStats {
  activeRuns: number
  ptyCount: number
  eventListeners: number
  sseClients: number
}

export interface DevhubCore extends DevhubApi, DevhubEvents {
  /** Live counts for long-run memory and leak diagnostics. */
  diagnostics(): CoreRuntimeStats
  /** Stops all runs. Call before the host process exits so no orphans are left behind. */
  dispose(reason?: 'quit' | 'update'): Promise<void>
}

/**
 * Transport-agnostic implementation of the DevHub API.
 * Must not import from 'electron': it is wrapped by the IPC layer today and an HTTP layer later.
 * Arguments arrive from untrusted transports, so services validate them at runtime.
 */
export function createDevhubCore(env: CoreEnvironment): DevhubCore {
  const projects = createProjectService({
    store: createJsonStore({
      filePath: join(env.dataDir, 'projects.json'),
      schema: projectsFileSchema,
      fallback: emptyProjectsFile
    }),
    platform: env.platform
  })

  const projectConfig = createProjectConfigService({ projects })

  const events = createEventBus((error) => console.error('[core] event listener failed', error))

  const settings = createSettingsService({
    store: createJsonStore({
      filePath: join(env.dataDir, 'settings.json'),
      schema: settingsFileSchema,
      fallback: emptySettingsFile
    }),
    isFile,
    emit: (event) => events.emit(event)
  })
  const detectors = createDefaultDetectors(env.platform)
  const scripts = createScriptService({ projects, detectors, settings })
  // Read synchronously at every stop; kept current by the settings events.
  let stopGraceMs = 5000
  const applySettings = (value: { stopGraceSeconds: number }): void => {
    stopGraceMs = value.stopGraceSeconds * 1000
  }
  settings.get().then(applySettings, () => undefined)
  events.subscribe((event) => {
    if (event.type === 'settings-updated') applySettings(event.settings)
  })

  const system = systemDeps(env.platform, process.env)
  const launchEnv = createLaunchEnvResolver({
    platform: env.platform,
    env: process.env,
    readRegistryKey,
    runInLoginShell
  })
  // Linux captures the login shell once; start now so the first script does not wait for it.
  void launchEnv()
  const shells = withPreferredShell(
    withCustomShells(
      createShellLocator({
        ...system,
        startupDir: join(env.dataDir, 'shell'),
        writeFile: writeFileEnsuringDir
      }),
      async () => (await settings.get()).customShells,
      isFile
    ),
    async () => (await settings.get()).defaultShell
  )
  const editors = createEditorService({
    projects,
    locator: createEditorLocator(system),
    launch: launchDetached,
    resolveEnv: launchEnv,
    platform: env.platform,
    customPath: async (editor) => (await settings.get()).editorPaths[editor],
    isFile
  })
  const systemTerminal = createSystemTerminalService({
    projects,
    locator: createTerminalLocator(system),
    launch: launchDetached,
    resolveEnv: launchEnv
  })

  const portConflicts = createPortGuard({
    isPortInUse: checkLocalPort,
    findOwner: createPortOwnerFinder({ platform: env.platform })
  })

  const killer = createProcessKiller({ platform: env.platform })
  // Remembers started processes so a session after a crash can offer to stop leftovers.
  const runRegistry = createRunRegistry({
    store: createJsonStore({
      filePath: join(env.dataDir, 'runs.json'),
      schema: runsFileSchema,
      fallback: emptyRunsFile
    }),
    readIdentities: createIdentityReader({ platform: env.platform }),
    killer
  })
  events.subscribe((event) => runRegistry.handle(event))

  const history = createRunHistory({
    store: createJsonStore({
      filePath: join(env.dataDir, 'run-history.json'),
      schema: runHistoryFileSchema,
      fallback: emptyRunHistoryFile
    }),
    logs: createHistoryLogStore(join(env.dataDir, 'history-logs')),
    projectIds: async () => (await projects.list()).map((project) => project.id),
    subscribe: (listener) => events.subscribe(listener),
    emit: (event) => events.emit(event)
  })

  const runs = createRunManager({
    scripts,
    portConflicts,
    portConflictPolicy: async () => (await settings.get()).portConflictPolicy,
    releasePorts: createPortReleaser({ platform: env.platform, graceMs: () => stopGraceMs }),
    projects,
    shells,
    spawn: nodePtySpawner,
    resolveEnv: launchEnv,
    killer,
    platform: env.platform,
    emit: (event) => events.emit(event),
    graceMs: () => stopGraceMs,
    afterScriptStart: () => history.flush()
  })

  const groupService = createGroupService({
    store: createJsonStore({
      filePath: join(env.dataDir, 'groups.json'),
      schema: groupsFileSchema,
      fallback: emptyGroupsFile
    }),
    projects
  })
  const groupRunner = createGroupRunner({
    groups: groupService,
    runs,
    subscribe: (listener) => events.subscribe(listener),
    checkPort: checkLocalPort,
    checkHttp: (url) => checkHttpOk(url),
    emit: (event) => events.emit(event),
    history: createGroupHistory(
      createJsonStore({
        filePath: join(env.dataDir, 'group-history.json'),
        schema: groupHistoryFileSchema,
        fallback: emptyGroupHistoryFile
      })
    )
  })

  const schedules = createScheduleService({
    store: createJsonStore({
      filePath: join(env.dataDir, 'schedules.json'),
      schema: schedulesFileSchema,
      fallback: emptySchedulesFile
    }),
    executor: createScheduleTargetExecutor({ scripts, runs, groupService, groupRunner }),
    emit: (event) => events.emit(event)
  })

  const recoveryFilePath = join(env.dataDir, 'session-recovery.json')
  const recovery = createSessionRecovery({
    filePath: recoveryFilePath,
    store: createJsonStore({
      filePath: recoveryFilePath,
      schema: recoveryFileSchema,
      fallback: emptyRecoveryFile
    }),
    appVersion: env.version,
    getRuns: () => runs.list(),
    listProjects: () => projects.list(),
    listScripts: (projectId) => scripts.list(projectId),
    listGroups: () => groupService.list(),
    listShells: async () => (await shells.list()).map(({ id, name }) => ({ id, name })),
    listOrphanCount: async () => (await runRegistry.orphans()).length,
    killOrphans: () => runRegistry.killOrphans(),
    startGroup: (groupId) => groupRunner.start(groupId),
    startScript: (projectId, scriptId) => runs.start(projectId, scriptId),
    startShell: (projectId, shellId, opts) => runs.startShell(projectId, shellId, opts),
    resolveShellCwds: runs.resolveRunCwds,
    emit: (event) => events.emit(event)
  })
  events.subscribe((event) => recovery.handle(event))

  const workspaces = createWorkspaceService({
    store: createJsonStore({
      filePath: join(env.dataDir, 'workspaces.json'),
      schema: workspacesFileSchema,
      fallback: emptyWorkspacesFile
    }),
    projects,
    platform: env.platform,
    scan: (root, depth) => scanWorkspace(root, { depth }),
    isActive: (projectId) =>
      runs.list().some((run) => run.projectId === projectId && run.status !== 'exited'),
    isDirectory,
    forgetProject: (projectId) => history.forgetProject(projectId),
    emit: (event) => events.emit(event)
  })
  // Picks up projects created or deleted while DevHub was not running.
  workspaces
    .rescanAll()
    .catch((error: unknown) => console.error('[core] workspace rescan failed', error))

  const health = createHealthMonitor({
    subscribe: (listener) => events.subscribe(listener),
    resolveTarget: async (run) =>
      healthTargetOf((await scripts.find(run.projectId, run.scriptId)).script),
    checkers: {
      checkPort: checkLocalPort,
      checkHttp: (port, path) => checkLocalHttp(port, path),
      checkAlive: async (runId) =>
        runs.list().some((r) => r.id === runId && r.status === 'running'),
      checkOutput: async (runId, pattern, regex) => {
        try {
          const text = runs.output(runId).data
          if (regex) {
            return new RegExp(pattern).test(text)
          }
          return text.includes(pattern)
        } catch {
          return false
        }
      }
    },
    emit: (event) => events.emit(event)
  })

  const repositories = createRepositoryService({
    store: createRepositoryStateStore(join(env.dataDir, 'repositories.json')),
    projects,
    dataDir: env.dataDir,
    credentialVault: env.credentialVault,
    emit: () => events.emit({ type: 'repositories-updated' })
  })
  const localApi = createLocalApi({
    projects,
    projectConfig,
    workspaces,
    editors,
    systemTerminal,
    schedules,
    events
  })

  const promptGit = createPromptGitRunner(join(env.dataDir, 'prompt-git-tools'))
  const api: DevhubApi = {
    ...createPromptApi(
      env.dataDir,
      repositories,
      () => events.emit({ type: 'prompts-updated' }),
      env.credentialVault,
      promptGit
    ),
    ...createMcpApi(env.dataDir, undefined, launchEnv),
    ...createSkillApi(env.dataDir, promptGit),
    ...createRepositoryApi(repositories),
    ...localApi,
    ...createGroupApi({ groupService, groupRunner, emit: (event) => events.emit(event) }),
    async getAppInfo() {
      return { version: env.version, platform: env.platform }
    },
    listScripts: (projectId) => scripts.list(projectId),
    startScript: (projectId, scriptId, options) => runs.start(projectId, scriptId, options),
    checkScriptPorts: async (projectId, scriptId) =>
      portConflicts((await scripts.find(projectId, scriptId)).script),
    ...createPortConflictApi({ scripts, portConflicts, emit: (event) => events.emit(event) }),
    listShells: async () => (await shells.list()).map(({ id, name }) => ({ id, name })),
    startShell: (projectId, shellId) => runs.startShell(projectId, shellId),
    stopRun: (runId) => runs.stop(runId),
    restartRun: (runId) => runs.restart(runId),
    listRuns: async () => runs.list(),
    listOrphanedRuns: () => runRegistry.orphans(),
    killOrphanedRuns: () => runRegistry.killOrphans(),
    dismissOrphanedRuns: () => runRegistry.dismissOrphans(),
    getSessionRecovery: () => recovery.getPrompt(),
    restoreSessionRecovery: (selection) => recovery.restore(selection),
    dismissSessionRecovery: () => recovery.dismiss(),
    listRunHistory: (projectId, scriptId) => history.list(projectId, scriptId),
    clearRunHistory: (projectId, scriptId) => history.clear(projectId, scriptId),
    getRunHistoryOutput: (projectId, scriptId, runId) => history.output(projectId, scriptId, runId),
    listRunHealth: async () => health.list(),
    getRunOutput: async (runId) => runs.output(runId),
    writeRunInput: async (runId, data) => runs.writeInput(runId, data),
    resizeRun: async (runId, cols, rows) => runs.resize(runId, cols, rows),
    removeRun: async (runId) => runs.remove(runId),
    getSettings: () => settings.get(),
    updateSettings: (patch) => settings.update(patch),
    runScheduleNow: (scheduleId) => schedules.runNow(scheduleId),
    getRemoteState: () => remote.state(),
    updateRemoteConfig: (patch) => remote.update(patch),
    regenerateRemoteToken: () => remote.regenerateToken()
  }

  // Off unless enabled in remote.json; serves the same api object as IPC (ADR 0022).
  const remote = createCoreRemoteHost(env.dataDir, env.webRoot, env.version, api, events)
  void remote.start()
  void schedules.start().catch((error: unknown) => {
    console.error('[core] schedule service failed to start', error)
  })

  let disposePromise: Promise<void> | null = null

  return {
    ...api,
    subscribe: (listener) => events.subscribe(listener),
    diagnostics: () => {
      const running = runs.list().filter((run) => run.status === 'running').length
      return {
        activeRuns: running,
        ptyCount: running,
        eventListeners: events.listenerCount(),
        sseClients: remote.sseCount()
      }
    },
    dispose: (reason = 'quit') => {
      if (disposePromise) return disposePromise
      disposePromise = (async () => {
        await recovery.freeze(reason)
        // No new remote requests while shutting down.
        await remote.dispose()
        await promptGit.dispose?.()
        await schedules.dispose()
        // Cancel sequences first so no step starts while the runs are being stopped.
        groupRunner.dispose()
        health.dispose()
        await runs.dispose()
        // The runs just stopped are recorded as they exit; let those writes finish.
        await history.flush()
        await workspaces.flush()
      })()
      return disposePromise
    }
  }
}
