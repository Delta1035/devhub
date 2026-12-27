import { join } from 'path'
import { DevhubError, type DevhubApi } from '@devhub/shared'
import { createPromptService, promptLocalStateSchema } from '../prompts/prompt-service'
import { PromptDocumentError } from '../prompts/prompt-codec'
import { createPromptStore } from '../prompts/prompt-store'
import { createPromptGitRunner, type PromptGitRunner } from '../prompts/prompt-git-runner'
import { archivePromptConflict } from '../prompts/prompt-conflict-archive'
import { readPromptConflicts } from '../prompts/prompt-conflicts'
import { readPromptDuplicateConflicts } from '../prompts/prompt-duplicate-conflicts'
import { resolvePromptFileConflicts } from '../prompts/prompt-conflict-resolution'
import { promptSyncConfigSchema } from '../prompts/prompt-sync-config'
import {
  createPromptSyncOperations,
  hasPendingPromptConflict
} from '../prompts/prompt-sync-operations'
import { createPromptSyncService } from '../prompts/prompt-sync-service'
import { createPromptTransaction } from '../prompts/prompt-transaction'
import { createPromptTransfer } from '../prompts/prompt-transfer'
import { validatePromptVault } from '../prompts/prompt-vault-validation'
import type { RepositoryService } from '../repositories/repository-service'
import type { CredentialVault } from '../repositories/types'
import { createJsonStore } from '../storage/json-store'

export function createPromptApi(
  dataDir: string,
  repositories: RepositoryService,
  emit: () => void,
  vault?: CredentialVault,
  gitRunner?: PromptGitRunner
): Pick<
  DevhubApi,
  | 'listPrompts'
  | 'savePrompt'
  | 'deletePrompt'
  | 'recordPromptUse'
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
  const transaction = createPromptTransaction(dataDir, validatePromptVault)
  const transfer = createPromptTransfer(dataDir)
  const git = gitRunner ?? createPromptGitRunner(join(dataDir, 'prompt-git-tools'))
  const prompts = createPromptService({
    store: createPromptStore(join(dataDir, 'prompt-vault')),
    local: createJsonStore({
      filePath: join(dataDir, 'prompt-local.json'),
      schema: promptLocalStateSchema,
      fallback: () => ({})
    }),
    repositories: () => repositories.list(),
    beforeAccess: () => transaction.recover(),
    beforeWrite: async () => {
      if (await hasPendingPromptConflict(dataDir))
        throw new Error('Resolve the prompt conflict before editing')
    },
    onContentChange: () => sync.markDirty(),
    emit
  })
  const sync = createPromptSyncService({
    store: createJsonStore({
      filePath: join(dataDir, 'prompt-sync.json'),
      schema: promptSyncConfigSchema.nullable(),
      fallback: () => null
    }),
    vault,
    exclusive: prompts.exclusive,
    pendingConflict: () => hasPendingPromptConflict(dataDir),
    archiveConflict: () => archivePromptConflict(dataDir),
    listConflicts: async () => ({
      files: await readPromptConflicts(dataDir, git),
      duplicates: await readPromptDuplicateConflicts(dataDir, git)
    }),
    resolveConflicts: (config, token, input) =>
      resolvePromptFileConflicts({ dataDir, config, git, token, ...input }),
    operations: (config, token, options) =>
      createPromptSyncOperations({
        dataDir,
        config,
        git,
        token,
        ...options
      }),
    emit
  })
  return {
    listPrompts: (query) => safePromptOperation(() => prompts.list(query)),
    savePrompt: (input, expected) => safePromptOperation(() => prompts.save(input, expected)),
    deletePrompt: (id, expected) => safePromptOperation(() => prompts.delete(id, expected)),
    recordPromptUse: (id) => safePromptOperation(() => prompts.recordUse(id)),
    getPromptSyncState: () => safePromptOperation(() => sync.state()),
    configurePromptSync: (input) => safePromptOperation(() => sync.configure(input)),
    syncPromptVault: (options) => safePromptOperation(() => sync.sync(options)),
    archivePromptSyncConflict: () => safePromptOperation(() => sync.archiveConflict()),
    listPromptSyncConflicts: () => safePromptOperation(() => sync.listConflicts()),
    resolvePromptSyncConflicts: (input) => safePromptOperation(() => sync.resolveConflicts(input)),
    inspectPromptImport: (directory) =>
      safePromptOperation(() => prompts.exclusive(() => transfer.inspect(directory))),
    importPromptVault: (directory, allowLikelySecrets) =>
      safePromptOperation(() =>
        prompts.exclusive(async () => {
          if (await hasPendingPromptConflict(dataDir))
            throw new Error('Resolve the prompt conflict before importing')
          const count = await transfer.import(directory, allowLikelySecrets)
          sync.markDirty()
          emit()
          return count
        })
      ),
    exportPromptVault: (parent) =>
      safePromptOperation(() => prompts.exclusive(() => transfer.export(parent)))
  }
}

async function safePromptOperation<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof PromptDocumentError) throw error
    const detail = error instanceof Error ? error.message : ''
    const messages: Record<string, string> = {
      'Prompt changed since editing began': 'Prompt changed since editing began',
      'Duplicate prompt ID': '提示词 ID 重复，已有内容未被覆盖',
      'Prompt path already exists': '提示词文件路径已存在，已有内容未被覆盖',
      'Prompt import may contain a secret': '导入内容可能包含凭据，请先检查',
      'Resolve the prompt conflict before editing': '请先处理或归档同步冲突',
      'Resolve the prompt conflict before importing': '请先处理或归档同步冲突',
      'A secure credential is required for this remote': '该远端需要可用的安全凭据和访问令牌',
      'SSH does not accept an HTTPS token': 'SSH 认证不使用 HTTPS 令牌',
      'Confirm the synchronization configuration change': '请确认更改同步配置',
      'Unable to apply the conflict choices; original copies are preserved':
        '无法应用冲突选择，原始副本已保留',
      '无法应用冲突选择，请检查 YAML、重复 ID 和疑似凭据；原始副本已保留':
        '无法应用冲突选择，请检查 YAML、重复 ID 和疑似凭据；原始副本已保留'
    }
    const safe = Object.hasOwn(messages, detail) ? messages[detail] : undefined
    throw new DevhubError(
      'INVALID_INPUT',
      safe ?? '提示词操作失败，请检查输入、文件和权限；已有数据已保留'
    )
  }
}
