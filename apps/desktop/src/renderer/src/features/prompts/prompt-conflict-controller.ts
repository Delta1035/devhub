import type {
  DevhubApi,
  PromptConflictDecision,
  PromptConflictSet,
  PromptDuplicateDecision,
  PromptSyncState
} from '@devhub/shared'

type ConflictApi = Pick<DevhubApi, 'listPromptSyncConflicts' | 'resolvePromptSyncConflicts'>
interface ConflictState {
  conflicts: PromptConflictSet
  files: Record<string, PromptConflictDecision>
  duplicates: Record<string, PromptDuplicateDecision>
  allowLikelySecrets: boolean
  loading: boolean
  busy: boolean
  done: boolean
  error: string | null
  result: PromptSyncState | null
}
export interface PromptConflictController {
  getSnapshot(): ConflictState
  subscribe(listener: () => void): () => void
  load(): Promise<void>
  setFileChoice(path: string, choice: PromptConflictDecision['choice']): void
  setFileContent(path: string, content: string): void
  setDuplicateChoice(id: string, choice: PromptDuplicateDecision['choice']): void
  setDuplicatePath(id: string, path: string): void
  setDuplicateContent(id: string, content: string): void
  setAllowLikelySecrets(value: boolean): void
  submit(): Promise<void>
}

export function createPromptConflictController(api: ConflictApi): PromptConflictController {
  let state: ConflictState = {
    conflicts: { files: [], duplicates: [] },
    files: {},
    duplicates: {},
    allowLikelySecrets: false,
    loading: false,
    busy: false,
    done: false,
    error: null,
    result: null
  }
  const listeners = new Set<() => void>()
  const update = (patch: Partial<ConflictState>): void => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  const message = (error: unknown): string =>
    error instanceof Error ? error.message : String(error)
  async function load(): Promise<void> {
    update({ loading: true, error: null, done: false, result: null })
    try {
      const conflicts = await api.listPromptSyncConflicts()
      update({ conflicts, files: {}, duplicates: {}, loading: false })
    } catch (error) {
      update({ loading: false, error: message(error) })
    }
  }
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    load,
    setFileChoice(path, choice) {
      const conflict = state.conflicts.files.find((item) => item.path === path)
      if (!conflict) return
      const decision: PromptConflictDecision =
        choice === 'manual'
          ? { path, choice, content: conflict.local ?? conflict.remote ?? '' }
          : { path, choice }
      update({ files: { ...state.files, [path]: decision } })
    },
    setFileContent(path, content) {
      const decision = state.files[path]
      if (decision?.choice === 'manual')
        update({ files: { ...state.files, [path]: { ...decision, content } } })
    },
    setDuplicateChoice(id, choice) {
      const conflict = state.conflicts.duplicates.find((item) => item.id === id)
      if (!conflict) return
      const preferred =
        conflict.versions.find(
          (version) => version.source === (choice === 'manual' ? 'local' : choice)
        ) ?? conflict.versions[0]
      const decision: PromptDuplicateDecision =
        choice === 'manual'
          ? {
              id,
              choice,
              path: preferred?.path ?? conflict.paths[0],
              content: preferred?.content ?? ''
            }
          : { id, choice, path: preferred?.path }
      update({ duplicates: { ...state.duplicates, [id]: decision } })
    },
    setDuplicatePath(id, path) {
      const decision = state.duplicates[id]
      if (decision) update({ duplicates: { ...state.duplicates, [id]: { ...decision, path } } })
    },
    setDuplicateContent(id, content) {
      const decision = state.duplicates[id]
      if (decision?.choice === 'manual')
        update({ duplicates: { ...state.duplicates, [id]: { ...decision, content } } })
    },
    setAllowLikelySecrets: (value) => update({ allowLikelySecrets: value }),
    async submit() {
      if (state.busy) return
      const decisions = state.conflicts.files.map((conflict) => state.files[conflict.path])
      const duplicateDecisions = state.conflicts.duplicates.map(
        (conflict) => state.duplicates[conflict.id]
      )
      if (
        (!decisions.length && !duplicateDecisions.length) ||
        decisions.some((item) => !item) ||
        duplicateDecisions.some((item) => !item)
      ) {
        update({ error: '请先为每个冲突选择处理方式' })
        return
      }
      update({ busy: true, error: null })
      try {
        const result = await api.resolvePromptSyncConflicts({
          decisions: decisions.filter((item) => item !== undefined),
          duplicateDecisions: duplicateDecisions.filter((item) => item !== undefined),
          allowLikelySecrets: state.allowLikelySecrets
        })
        if (result.status === 'conflict') {
          update({ busy: false, result })
          await load()
        } else update({ busy: false, done: true, result })
      } catch (error) {
        update({ busy: false, error: message(error) })
      }
    }
  }
}
