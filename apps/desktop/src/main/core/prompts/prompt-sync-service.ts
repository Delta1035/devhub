import { z } from 'zod'
import type {
  PromptConflictResolutionInput,
  PromptConflictSet,
  PromptSyncConfigurationInput,
  PromptSyncState
} from '@devhub/shared'
import type { CredentialVault } from '../repositories/types'
import type { JsonStore } from '../storage/json-store'
import { promptSyncConfigSchema, type PromptSyncConfig } from './prompt-sync-config'
import {
  createPromptSyncEngine,
  type PromptSyncOperations,
  type PromptSyncResult
} from './prompt-sync-engine'
import { promptConflictResolutionInputSchema } from './prompt-conflict-resolution'

const credentialKey = 'prompt-vault'
const inputSchema = z
  .object({
    remoteUrl: z.string(),
    branch: z.string(),
    auth: z.enum(['https', 'ssh']),
    token: z.string().min(1).max(8192).optional(),
    replaceExisting: z.boolean().optional()
  })
  .strict()
const optionsSchema = z
  .object({ allowCreateBranch: z.boolean().optional(), allowLikelySecrets: z.boolean().optional() })
  .strict()
type SyncOptions = z.infer<typeof optionsSchema>

interface SyncServiceDeps {
  store: JsonStore<PromptSyncConfig | null>
  vault?: CredentialVault
  exclusive: <T>(action: () => Promise<T>) => Promise<T>
  pendingConflict: () => Promise<boolean>
  archiveConflict: () => Promise<string>
  listConflicts: () => Promise<PromptConflictSet>
  resolveConflicts: (
    config: PromptSyncConfig,
    token: string | undefined,
    input: PromptConflictResolutionInput
  ) => Promise<PromptSyncResult>
  operations: (
    config: PromptSyncConfig,
    token: string | undefined,
    options: SyncOptions
  ) => PromptSyncOperations
  emit: () => void
}

export interface PromptSyncService {
  state(): Promise<PromptSyncState>
  configure(input: PromptSyncConfigurationInput): Promise<PromptSyncState>
  sync(options?: SyncOptions): Promise<PromptSyncState>
  markDirty(): void
  archiveConflict(): Promise<string>
  listConflicts(): Promise<PromptConflictSet>
  resolveConflicts(input: PromptConflictResolutionInput): Promise<PromptSyncState>
}

export function createPromptSyncService({
  store,
  vault,
  exclusive,
  pendingConflict,
  archiveConflict,
  listConflicts,
  resolveConflicts,
  operations,
  emit
}: SyncServiceDeps): PromptSyncService {
  let status: 'local-changes' | 'syncing' | 'synced' | 'error' = 'local-changes'
  let phase = ''
  let busy = false
  let conflict = false
  let dirtyDuringSync = false

  async function state(): Promise<PromptSyncState> {
    const config = await store.read()
    if (!config) return { status: 'unconfigured' }
    const credentialConfigured =
      config.auth === 'https' ? Boolean(await vault?.get(credentialKey)) : false
    const publicConfig = { ...config, credentialConfigured }
    if (status === 'syncing') return { status, config: publicConfig }
    if (conflict || (await pendingConflict())) return { status: 'conflict', config: publicConfig }
    if (status === 'error') return { status, config: publicConfig, phase }
    return { status, config: publicConfig }
  }

  return {
    state,
    configure: (input) =>
      exclusive(async () => {
        if (busy || (await pendingConflict()))
          throw new Error('Resolve or cancel synchronization before changing its configuration')
        const parsed = inputSchema.parse(input)
        const config = promptSyncConfigSchema.parse({
          remoteUrl: parsed.remoteUrl,
          branch: parsed.branch,
          auth: parsed.auth
        })
        const previous = await store.read()
        if (
          previous &&
          (previous.remoteUrl !== config.remoteUrl ||
            previous.branch !== config.branch ||
            previous.auth !== config.auth) &&
          !parsed.replaceExisting
        ) {
          throw new Error('Confirm the synchronization configuration change')
        }
        const oldToken =
          config.auth === 'https' ? ((await vault?.get(credentialKey)) ?? null) : null
        if (
          config.auth === 'https' &&
          (!vault || (!parsed.token && (previous?.remoteUrl !== config.remoteUrl || !oldToken)))
        ) {
          throw new Error('A secure credential is required for this remote')
        }
        if (parsed.token && config.auth !== 'https')
          throw new Error('SSH does not accept an HTTPS token')
        if (parsed.token) await vault!.set(credentialKey, parsed.token)
        try {
          await store.write(config)
        } catch (error) {
          if (parsed.token && vault) {
            if (oldToken) await vault.set(credentialKey, oldToken)
            else await vault.delete(credentialKey)
          }
          throw error
        }
        status = 'local-changes'
        conflict = false
        emit()
        return state()
      }),
    async sync(input) {
      if (busy) throw new Error('Prompt synchronization is already running')
      const options = optionsSchema.parse(input ?? {})
      busy = true
      dirtyDuringSync = false
      try {
        const config = await store.read()
        if (!config) throw new Error('Prompt synchronization is not configured')
        const token = config.auth === 'https' ? await vault?.get(credentialKey) : undefined
        if (config.auth === 'https' && !token) throw new Error('Prompt credential is unavailable')
        const steps = operations(config, token ?? undefined, options)
        const engine = createPromptSyncEngine({
          ...steps,
          recover: () => exclusive(steps.recover),
          commitLocal: () =>
            exclusive(async () => {
              await steps.commitLocal()
              await steps.stage()
            }),
          stage: async () => undefined,
          publish: () => exclusive(steps.publish)
        })
        engine.subscribe((next) => {
          if (next.status === 'syncing') {
            status = 'syncing'
            emit()
          }
        })
        const result = await engine.sync()
        if (result.status === 'error') {
          status = 'error'
          phase = result.phase
        } else if (result.status === 'synced') {
          status = dirtyDuringSync ? 'local-changes' : 'synced'
          conflict = false
        } else {
          status = 'local-changes'
          conflict = true
        }
        emit()
        return state()
      } finally {
        busy = false
      }
    },
    archiveConflict: () =>
      exclusive(async () => {
        if (busy) throw new Error('Prompt synchronization is already running')
        const path = await archiveConflict()
        conflict = false
        status = 'local-changes'
        emit()
        return path
      }),
    listConflicts: () => exclusive(listConflicts),
    async resolveConflicts(input) {
      if (busy) throw new Error('Prompt synchronization is already running')
      const parsed = promptConflictResolutionInputSchema.parse(input)
      busy = true
      try {
        return await exclusive(async () => {
          const config = await store.read()
          if (!config) throw new Error('Prompt synchronization is not configured')
          const token = config.auth === 'https' ? await vault?.get(credentialKey) : undefined
          if (config.auth === 'https' && !token) throw new Error('Prompt credential is unavailable')
          status = 'syncing'
          emit()
          let result: PromptSyncResult
          try {
            result = await resolveConflicts(config, token ?? undefined, parsed)
          } catch {
            status = 'local-changes'
            conflict = true
            emit()
            throw new Error('无法应用冲突选择，请检查 YAML、重复 ID 和疑似凭据；原始副本已保留')
          }
          if (result.status === 'error') {
            status = 'error'
            phase = result.phase
            conflict = false
          } else if (result.status === 'synced') {
            status = 'synced'
            conflict = false
          } else {
            status = 'local-changes'
            conflict = true
          }
          emit()
          return state()
        })
      } finally {
        busy = false
      }
    },
    markDirty() {
      if (busy) {
        dirtyDuringSync = true
        if (status !== 'syncing') status = 'local-changes'
      } else status = 'local-changes'
    }
  }
}
