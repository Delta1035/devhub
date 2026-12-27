import type { DevhubApi } from '@devhub/shared'

type TransferApi = Pick<
  DevhubApi,
  'inspectPromptImport' | 'importPromptVault' | 'exportPromptVault'
>
interface TransferState {
  busy: boolean
  error: string | null
  notice: string | null
  warning: { directory: string; count: number } | null
}
export interface PromptTransferController {
  getSnapshot(): TransferState
  subscribe(listener: () => void): () => void
  chooseImport(): Promise<void>
  confirmImport(): Promise<void>
  cancelImport(): void
  chooseExport(): Promise<void>
}

export function createPromptTransferController(
  api: TransferApi,
  pickDirectory: () => Promise<string | null>
): PromptTransferController {
  let state: TransferState = { busy: false, error: null, notice: null, warning: null }
  const listeners = new Set<() => void>()
  const update = (patch: Partial<TransferState>): void => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  const message = (error: unknown): string =>
    error instanceof Error ? error.message : String(error)
  async function runImport(directory: string, allowLikelySecrets: boolean): Promise<void> {
    const count = await api.importPromptVault(directory, allowLikelySecrets)
    update({ busy: false, warning: null, notice: `已导入 ${count} 条提示词` })
  }
  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async chooseImport() {
      if (state.busy) return
      update({ busy: true, error: null, notice: null, warning: null })
      try {
        const directory = await pickDirectory()
        if (!directory) {
          update({ busy: false })
          return
        }
        const inspection = await api.inspectPromptImport(directory)
        if (inspection.likelySecrets)
          update({ busy: false, warning: { directory, count: inspection.count } })
        else await runImport(directory, false)
      } catch (error) {
        update({ busy: false, error: message(error) })
      }
    },
    async confirmImport() {
      if (state.busy || !state.warning) return
      const directory = state.warning.directory
      update({ busy: true, error: null })
      try {
        await runImport(directory, true)
      } catch (error) {
        update({ busy: false, error: message(error) })
      }
    },
    cancelImport: () => update({ warning: null }),
    async chooseExport() {
      if (state.busy) return
      update({ busy: true, error: null, notice: null })
      try {
        const parent = await pickDirectory()
        if (!parent) {
          update({ busy: false })
          return
        }
        const path = await api.exportPromptVault(parent)
        update({ busy: false, notice: `已导出到：${path}` })
      } catch (error) {
        update({ busy: false, error: message(error) })
      }
    }
  }
}
