import type { DevhubApi, PromptSyncState } from '@devhub/shared'

type SyncApi = Pick<
  DevhubApi,
  'getPromptSyncState' | 'configurePromptSync' | 'syncPromptVault' | 'archivePromptSyncConflict'
>
interface SyncViewState {
  remote: PromptSyncState
  open: boolean
  busy: boolean
  error: string | null
  archivedPath: string | null
  remoteUrl: string
  branch: string
  auth: 'https' | 'ssh'
  token: string
  allowCreateBranch: boolean
  allowLikelySecrets: boolean
}

export interface PromptSyncController {
  getSnapshot(): SyncViewState
  subscribe(listener: () => void): () => void
  load(): Promise<void>
  configure(): Promise<void>
  sync(): Promise<void>
  archiveConflict(): Promise<void>
  patch(
    value: Partial<
      Pick<
        SyncViewState,
        | 'open'
        | 'remoteUrl'
        | 'branch'
        | 'auth'
        | 'token'
        | 'allowCreateBranch'
        | 'allowLikelySecrets'
      >
    >
  ): void
}

export function createPromptSyncController(api: SyncApi): PromptSyncController {
  let state: SyncViewState = {
    remote: { status: 'unconfigured' },
    open: false,
    busy: false,
    error: null,
    archivedPath: null,
    remoteUrl: '',
    branch: 'main',
    auth: 'https',
    token: '',
    allowCreateBranch: false,
    allowLikelySecrets: false
  }
  const listeners = new Set<() => void>()
  const update = (value: Partial<SyncViewState>): void => {
    state = { ...state, ...value }
    listeners.forEach((listener) => listener())
  }
  const message = (error: unknown): string =>
    error instanceof Error ? error.message : String(error)
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    patch: (value) => update(value),
    async load() {
      try {
        const remote = await api.getPromptSyncState()
        const config = remote.status === 'unconfigured' ? null : remote.config
        update({
          remote,
          ...(!state.open && config
            ? { remoteUrl: config.remoteUrl, branch: config.branch, auth: config.auth }
            : {})
        })
      } catch (error) {
        update({ error: message(error) })
      }
    },
    async configure() {
      if (state.busy) return
      update({ busy: true, error: null })
      try {
        const remote = await api.configurePromptSync({
          remoteUrl: state.remoteUrl,
          branch: state.branch,
          auth: state.auth,
          token: state.auth === 'https' && state.token ? state.token : undefined,
          replaceExisting: true
        })
        update({ remote, busy: false, token: '', open: false })
      } catch (error) {
        update({ busy: false, error: message(error) })
      }
    },
    async sync() {
      if (state.busy) return
      update({ busy: true, error: null })
      try {
        const remote = await api.syncPromptVault({
          allowCreateBranch: state.allowCreateBranch,
          allowLikelySecrets: state.allowLikelySecrets
        })
        update({ remote, busy: false, allowCreateBranch: false, allowLikelySecrets: false })
      } catch (error) {
        update({ busy: false, error: message(error) })
      }
    },
    async archiveConflict() {
      if (state.busy) return
      update({ busy: true, error: null })
      try {
        const archivedPath = await api.archivePromptSyncConflict()
        const remote = await api.getPromptSyncState()
        update({ archivedPath, remote, busy: false })
      } catch (error) {
        update({ busy: false, error: message(error) })
      }
    }
  }
}
