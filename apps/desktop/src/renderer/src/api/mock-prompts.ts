import type { DevhubApi, PromptDocument, PromptSyncState } from '@devhub/shared'
import { mockEvents } from './mock-events'

export function createMockPromptApi(): Pick<
  DevhubApi,
  | 'listPrompts'
  | 'savePrompt'
  | 'deletePrompt'
  | 'recordPromptUse'
  | 'listPromptClients'
  | 'importClientPrompt'
  | 'activateClientPrompt'
  | 'deactivateClientPrompt'
  | 'releaseClientPrompt'
  | 'getPromptSyncState'
  | 'configurePromptSync'
  | 'syncPromptVault'
  | 'archivePromptSyncConflict'
  | 'listPromptSyncConflicts'
  | 'resolvePromptSyncConflicts'
  | 'inspectPromptImport'
  | 'importPromptVault'
  | 'exportPromptVault'
> {
  const prompts: PromptDocument[] = []
  let sync: PromptSyncState = { status: 'unconfigured' }
  return {
    async listPrompts() {
      return prompts.map((document) => ({ document, projects: [] }))
    },
    async savePrompt(input, expected) {
      const index = prompts.findIndex((prompt) => prompt.id === input.id)
      if (
        expected !== undefined &&
        (expected === null
          ? index >= 0
          : index < 0 || JSON.stringify(prompts[index]) !== JSON.stringify(expected))
      ) {
        throw new Error('Prompt changed since editing began')
      }
      if (index < 0) prompts.push(input)
      else prompts[index] = input
      mockEvents.emit({ type: 'prompts-updated' })
      return input
    },
    async deletePrompt(id, expected) {
      const index = prompts.findIndex((prompt) => prompt.id === id)
      if (
        expected !== undefined &&
        (index < 0 || JSON.stringify(prompts[index]) !== JSON.stringify(expected))
      ) {
        throw new Error('Prompt changed since editing began')
      }
      if (index >= 0) prompts.splice(index, 1)
      mockEvents.emit({ type: 'prompts-updated' })
    },
    async recordPromptUse() {
      mockEvents.emit({ type: 'prompts-updated' })
    },
    async listPromptClients() {
      return [
        {
          client: 'claude',
          path: '~/.claude/CLAUDE.md',
          activeId: null,
          status: 'unmanaged',
          exists: false
        },
        {
          client: 'codex',
          path: '~/.codex/AGENTS.md',
          activeId: null,
          status: 'unmanaged',
          exists: false
        }
      ]
    },
    async importClientPrompt() {
      throw new Error('模拟模式没有客户端指令文件')
    },
    async activateClientPrompt() {
      throw new Error('模拟模式不能修改客户端指令文件')
    },
    async deactivateClientPrompt() {
      throw new Error('模拟模式不能修改客户端指令文件')
    },
    async releaseClientPrompt() {
      throw new Error('模拟模式不能修改客户端指令文件')
    },
    async getPromptSyncState() {
      return sync
    },
    async configurePromptSync(input) {
      sync = {
        status: 'local-changes',
        config: {
          remoteUrl: input.remoteUrl,
          branch: input.branch,
          auth: input.auth,
          credentialConfigured: input.auth === 'https' && Boolean(input.token)
        }
      }
      return sync
    },
    async syncPromptVault() {
      if (sync.status !== 'unconfigured') sync = { status: 'synced', config: sync.config }
      return sync
    },
    async archivePromptSyncConflict() {
      if (sync.status !== 'unconfigured') sync = { status: 'local-changes', config: sync.config }
      return 'mock-conflict-archive'
    },
    async listPromptSyncConflicts() {
      return { files: [], duplicates: [] }
    },
    async resolvePromptSyncConflicts() {
      if (sync.status !== 'unconfigured') sync = { status: 'synced', config: sync.config }
      return sync
    },
    async inspectPromptImport() {
      return { count: 0, likelySecrets: false }
    },
    async importPromptVault() {
      return 0
    },
    async exportPromptVault() {
      return 'mock-export'
    }
  }
}
