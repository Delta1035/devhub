import { unlink } from 'fs/promises'
import {
  DevhubError,
  sessionRecoverySelectionSchema,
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
import { isDirectory as isDirectoryOnDisk } from '../fs/is-directory'
import type { JsonStore } from '../storage/json-store'
import {
  buildRecoverySnapshot,
  emptyRecoveryFile,
  isEmptySnapshot,
  recoveryFileSchema,
  resolveRecoveryItems,
  type RecoveryFile
} from './recovery-snapshot'

export { emptyRecoveryFile, recoveryFileSchema, type RecoveryFile }

export interface SessionRecovery {
  /** Feed every core event here. */
  handle(event: DevhubEvent): void
  /** Freezes and persists the active tasks snapshot right before shutdown stops them. */
  freeze(reason: 'quit' | 'update'): Promise<void>
  thaw(): Promise<void>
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
  startShell: (projectId: string, shellId: ShellId, options?: { cwd?: string }) => Promise<unknown>
  resolveShellCwds?: (
    runIds: string[],
    options?: { live?: boolean }
  ) => Promise<Map<string, string>>
  isDirectory?: (path: string) => Promise<boolean>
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
    resolveShellCwds = async () => new Map(),
    isDirectory = isDirectoryOnDisk,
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

  const buildSnapshot = (
    reason: SessionRecoveryReason,
    shellCwds?: ReadonlyMap<string, string>
  ): RecoveryFile =>
    buildRecoverySnapshot({
      reason,
      appVersion,
      now: now(),
      runs: getRuns(),
      groupStates,
      shellCwds
    })

  const buildSnapshotWithCwds = async (
    reason: SessionRecoveryReason,
    live: boolean
  ): Promise<RecoveryFile> => {
    const base = buildSnapshot(reason)
    if (base.shells.length === 0) return base
    const cwds = await resolveShellCwds(
      base.shells.map((entry) => entry.runId),
      { live }
    ).catch(() => new Map<string, string>())
    return buildSnapshot(reason, cwds)
  }

  const resolveItems = (snapshot: RecoveryFile): Promise<RecoveryItem[]> =>
    resolveRecoveryItems(snapshot, {
      listProjects,
      listScripts,
      listGroups,
      listShells,
      isDirectory
    })

  return {
    handle(event) {
      if (event.type === 'group-updated') {
        groupStates.set(event.state.groupId, event.state)
      } else if (event.type !== 'run-updated' && event.type !== 'run-removed') {
        return
      }
      if (frozen) return
      // Once the current session tracks its own runs, it supersedes any stale file on disk;
      // until then, keep any unacted crash snapshot untouched while current runs are empty.
      const snapshot = buildSnapshot('crash')
      if (pending !== null && !hasLiveWrites && isEmptySnapshot(snapshot)) return
      if (!isEmptySnapshot(snapshot)) hasLiveWrites = true
      void enqueue(async () => {
        if (frozen) return
        await persistSnapshot(await buildSnapshotWithCwds('crash', false))
      }).catch((error: unknown) => console.warn('[recovery] could not update snapshot', error))
    },

    async freeze(reason) {
      await enqueue(async () => {
        if (frozen) return
        frozen = true
        await persistSnapshot(
          await buildSnapshotWithCwds(reason === 'update' ? 'update' : 'restart', true)
        )
      })
    },

    async thaw() {
      await enqueue(async () => {
        if (!frozen) return
        frozen = false
        await persistSnapshot(await buildSnapshotWithCwds('crash', false))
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
        if (!frozen) await persistSnapshot(await buildSnapshotWithCwds('crash', false))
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
            startShell(item.projectId, item.shellId, item.cwd ? { cwd: item.cwd } : undefined)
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
        if (!frozen) await persistSnapshot(await buildSnapshotWithCwds('crash', false))
      })
      emit({ type: 'session-recovery-updated' })
    }
  }
}
