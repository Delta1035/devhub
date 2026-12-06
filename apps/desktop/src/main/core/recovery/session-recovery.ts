import { unlink } from 'fs/promises'
import { z } from 'zod'
import {
  activeGroups,
  DevhubError,
  sessionRecoveryReasonSchema,
  sessionRecoverySelectionSchema,
  shellIdSchema,
  type DevhubEvent,
  type Group,
  type GroupRunState,
  type Project,
  type ProjectScripts,
  type RecoveryItem,
  type Run,
  type SessionRecoveryFailure,
  type SessionRecoveryReason,
  type SessionRecoveryRestoreResult,
  type SessionRecoveryState,
  type ShellId,
  type ShellInfo
} from '@devhub/shared'
import type { JsonStore } from '../storage/json-store'

const storedGroupSchema = z.object({
  groupId: z.string().min(1),
  name: z.string().min(1)
})

const storedScriptSchema = z.object({
  projectId: z.string().min(1),
  scriptId: z.string().min(1),
  title: z.string().min(1),
  command: z.string().min(1)
})

const storedShellSchema = z.object({
  runId: z.string().min(1),
  projectId: z.string().min(1),
  shellId: shellIdSchema,
  title: z.string().min(1)
})

export const recoveryFileSchema = z.object({
  version: z.literal(1),
  reason: sessionRecoveryReasonSchema,
  appVersion: z.string(),
  savedAt: z.string(),
  groups: z.array(storedGroupSchema),
  scripts: z.array(storedScriptSchema),
  shells: z.array(storedShellSchema)
})
export type RecoveryFile = z.infer<typeof recoveryFileSchema>

export const emptyRecoveryFile = (): RecoveryFile => ({
  version: 1,
  reason: 'crash',
  appVersion: '',
  savedAt: '',
  groups: [],
  scripts: [],
  shells: []
})

const isEmptySnapshot = (file: RecoveryFile): boolean =>
  file.groups.length === 0 && file.scripts.length === 0 && file.shells.length === 0

export interface SessionRecovery {
  /** Feed every core event here. */
  handle(event: DevhubEvent): void
  /** Freezes and persists the active tasks snapshot right before shutdown stops them. */
  freeze(reason: 'quit' | 'update'): Promise<void>
  /** Validated tasks from the previous session eligible for restoration, or null if none. */
  getPrompt(): Promise<SessionRecoveryState | null>
  /** Re-runs selected items (stopping crash orphans first when present) and clears the prompt. */
  restore(selection?: unknown): Promise<SessionRecoveryRestoreResult>
  /** Clears the recovery prompt without starting anything. */
  dismiss(): Promise<void>
}

export interface SessionRecoveryDeps {
  filePath: string
  store: JsonStore<RecoveryFile>
  removeFile?: (filePath: string) => Promise<void>
  appVersion: string
  getRuns: () => Run[]
  listProjects: () => Promise<Project[]>
  listScripts: (projectId: string) => Promise<ProjectScripts>
  listGroups: () => Promise<Group[]>
  listShells: () => Promise<ShellInfo[]>
  listOrphanCount: () => Promise<number>
  killOrphans: () => Promise<void>
  startGroup: (groupId: string) => Promise<unknown>
  startScript: (projectId: string, scriptId: string) => Promise<unknown>
  startShell: (projectId: string, shellId: ShellId) => Promise<unknown>
  emit?: (event: DevhubEvent) => void
  now?: () => Date
}

const defaultRemoveFile = async (filePath: string): Promise<void> => {
  try {
    await unlink(filePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export function createSessionRecovery(deps: SessionRecoveryDeps): SessionRecovery {
  const {
    filePath,
    store,
    removeFile = defaultRemoveFile,
    appVersion,
    getRuns,
    listProjects,
    listScripts,
    listGroups,
    listShells,
    listOrphanCount,
    killOrphans,
    startGroup,
    startScript,
    startShell,
    emit = () => undefined,
    now = () => new Date()
  } = deps

  let frozen = false
  let fileExistsOnDisk = false
  let hasLiveWrites = false
  let pending: RecoveryFile | null = null
  const groupStates = new Map<string, GroupRunState>()
  let queue: Promise<unknown> = Promise.resolve()

  const ready = (async () => {
    const saved = await store.read()
    if (!isEmptySnapshot(saved)) {
      fileExistsOnDisk = true
      pending = saved
    }
  })().catch((error: unknown) => {
    console.warn('[recovery] could not read previous session snapshot', error)
  })
  queue = ready

  const enqueue = <T>(action: () => Promise<T>): Promise<T> => {
    const next = queue.then(() => ready).then(action)
    queue = next.catch(() => undefined)
    return next
  }

  const persistSnapshot = async (snapshot: RecoveryFile): Promise<void> => {
    if (isEmptySnapshot(snapshot)) {
      if (fileExistsOnDisk) {
        await removeFile(filePath)
        fileExistsOnDisk = false
      }
      return
    }
    await store.write(snapshot)
    fileExistsOnDisk = true
  }

  const buildSnapshot = (reason: SessionRecoveryReason): RecoveryFile => {
    const runs = getRuns()
    const active = activeGroups([...groupStates.values()], runs)
    const coveredRunIds = new Set(active.flatMap((group) => group.runIds))

    const groups = active.map((group) => ({
      groupId: group.groupId,
      name: groupStates.get(group.groupId)?.group?.name ?? group.groupId
    }))

    const seenScripts = new Set<string>()
    const scripts: RecoveryFile['scripts'] = []
    const shells: RecoveryFile['shells'] = []

    for (const run of runs) {
      if (run.status === 'exited') continue
      if (run.kind === 'script') {
        if (coveredRunIds.has(run.id)) continue
        const key = `${run.projectId}:${run.scriptId}`
        if (seenScripts.has(key)) continue
        seenScripts.add(key)
        scripts.push({
          projectId: run.projectId,
          scriptId: run.scriptId,
          title: run.title,
          command: run.command
        })
      } else {
        shells.push({
          runId: run.id,
          projectId: run.projectId,
          shellId: run.shellId,
          title: run.title
        })
      }
    }

    return {
      version: 1,
      reason,
      appVersion,
      savedAt: now().toISOString(),
      groups,
      scripts,
      shells
    }
  }

  const resolveItems = async (snapshot: RecoveryFile): Promise<RecoveryItem[]> => {
    const [projects, groups, shells] = await Promise.all([
      listProjects(),
      listGroups(),
      listShells()
    ])
    const projectMap = new Map(projects.map((project) => [project.id, project]))
    const groupMap = new Map(groups.map((group) => [group.id, group]))
    const shellIds = new Set(shells.map((shell) => shell.id))

    const items: RecoveryItem[] = []

    for (const entry of snapshot.groups) {
      const group = groupMap.get(entry.groupId)
      if (!group) continue
      items.push({
        id: `group:${group.id}`,
        kind: 'group',
        groupId: group.id,
        name: group.name
      })
    }

    const scriptProjectIds = [
      ...new Set(
        snapshot.scripts
          .map((entry) => entry.projectId)
          .filter((projectId) => projectMap.has(projectId))
      )
    ]
    const scriptsByProject = new Map<string, ProjectScripts['scripts']>()
    await Promise.all(
      scriptProjectIds.map(async (projectId) => {
        try {
          const result = await listScripts(projectId)
          if (result.status === 'ok') scriptsByProject.set(projectId, result.scripts)
        } catch {
          // Ignore unreadable project directory during recovery filtering.
        }
      })
    )

    for (const entry of snapshot.scripts) {
      const project = projectMap.get(entry.projectId)
      if (!project) continue
      const script = scriptsByProject
        .get(entry.projectId)
        ?.find((candidate) => candidate.id === entry.scriptId)
      if (!script) continue
      items.push({
        id: `script:${project.id}:${script.id}`,
        kind: 'script',
        projectId: project.id,
        projectName: project.name,
        scriptId: script.id,
        title: script.name,
        command: script.command
      })
    }

    for (const entry of snapshot.shells) {
      const project = projectMap.get(entry.projectId)
      if (!project || !shellIds.has(entry.shellId)) continue
      items.push({
        id: `shell:${entry.runId}`,
        kind: 'shell',
        projectId: project.id,
        projectName: project.name,
        shellId: entry.shellId,
        title: entry.title
      })
    }

    return items
  }

  return {
    handle(event) {
      if (frozen) return
      if (event.type === 'group-updated') {
        groupStates.set(event.state.groupId, event.state)
      } else if (event.type !== 'run-updated' && event.type !== 'run-removed') {
        return
      }
      // Once the current session tracks its own runs, it supersedes any stale file on disk;
      // until then, keep any unacted crash snapshot untouched while current runs are empty.
      const snapshot = buildSnapshot('crash')
      if (pending !== null && !hasLiveWrites && isEmptySnapshot(snapshot)) return
      if (!isEmptySnapshot(snapshot)) hasLiveWrites = true
      void enqueue(() => {
        if (frozen) return Promise.resolve()
        return persistSnapshot(buildSnapshot('crash'))
      }).catch((error: unknown) => console.warn('[recovery] could not update snapshot', error))
    },

    async freeze(reason) {
      await enqueue(async () => {
        if (frozen) return
        frozen = true
        await persistSnapshot(buildSnapshot(reason === 'update' ? 'update' : 'restart'))
      })
    },

    async getPrompt(): Promise<SessionRecoveryState | null> {
      await ready
      await queue
      if (!pending) return null
      const snapshot = pending
      const [items, orphanCount] = await Promise.all([resolveItems(snapshot), listOrphanCount()])
      if (items.length === 0) {
        pending = null
        await enqueue(async () => {
          if (!frozen && isEmptySnapshot(buildSnapshot('crash'))) {
            await persistSnapshot(emptyRecoveryFile())
          }
        })
        return null
      }
      return {
        reason: snapshot.reason,
        previousVersion: snapshot.appVersion || undefined,
        currentVersion: appVersion || undefined,
        savedAt: snapshot.savedAt,
        orphanCount,
        items
      }
    },

    async restore(rawSelection?: unknown): Promise<SessionRecoveryRestoreResult> {
      let selectedIds: Set<string> | null = null
      if (rawSelection !== undefined) {
        const parsed = sessionRecoverySelectionSchema.safeParse(rawSelection)
        if (!parsed.success) {
          throw new DevhubError('INVALID_INPUT', '恢复选项无效')
        }
        selectedIds = new Set(parsed.data.itemIds)
      }

      await ready
      const snapshot = pending
      pending = null
      hasLiveWrites = true
      if (!snapshot) {
        emit({ type: 'session-recovery-updated' })
        return { restoredCount: 0, failed: [] }
      }

      const items = await resolveItems(snapshot)
      const selected = selectedIds ? items.filter((item) => selectedIds.has(item.id)) : items

      await enqueue(async () => {
        if (!frozen) await persistSnapshot(buildSnapshot('crash'))
      })

      if (selected.length === 0) {
        emit({ type: 'session-recovery-updated' })
        return { restoredCount: 0, failed: [] }
      }

      if ((await listOrphanCount()) > 0) {
        await killOrphans()
      }

      let restoredCount = 0
      const failed: SessionRecoveryFailure[] = []

      const tryRestore = async (
        item: RecoveryItem,
        label: string,
        action: () => Promise<unknown>
      ): Promise<void> => {
        try {
          await action()
          restoredCount += 1
        } catch (error) {
          failed.push({ id: item.id, label, message: errorMessage(error) })
        }
      }

      for (const item of selected) {
        if (item.kind === 'group') {
          await tryRestore(item, item.name, () => startGroup(item.groupId))
        }
      }
      for (const item of selected) {
        if (item.kind === 'script') {
          await tryRestore(item, `${item.projectName} · ${item.title}`, () =>
            startScript(item.projectId, item.scriptId)
          )
        }
      }
      for (const item of selected) {
        if (item.kind === 'shell') {
          await tryRestore(item, `${item.projectName} · ${item.title}`, () =>
            startShell(item.projectId, item.shellId)
          )
        }
      }

      emit({ type: 'session-recovery-updated' })
      return { restoredCount, failed }
    },

    async dismiss(): Promise<void> {
      await ready
      if (!pending) return
      pending = null
      hasLiveWrites = true
      await enqueue(async () => {
        if (!frozen) await persistSnapshot(buildSnapshot('crash'))
      })
      emit({ type: 'session-recovery-updated' })
    }
  }
}
