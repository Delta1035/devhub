import { describe, expect, it, vi } from 'vitest'
import { createPromptSyncController } from './prompt-sync-controller'

describe('prompt sync controller', () => {
  it('does not retain a token after configuring and requires explicit sync options', async () => {
    const api = {
      getPromptSyncState: vi.fn(async () => ({ status: 'unconfigured' as const })),
      configurePromptSync: vi.fn(async (input) => ({
        status: 'local-changes' as const,
        config: {
          remoteUrl: input.remoteUrl,
          branch: input.branch,
          auth: input.auth,
          credentialConfigured: true
        }
      })),
      syncPromptVault: vi.fn(async () => ({ status: 'unconfigured' as const })),
      archivePromptSyncConflict: vi.fn(async () => 'archive')
    }
    const controller = createPromptSyncController(api)
    await controller.load()
    controller.patch({ remoteUrl: 'https://example.com/a/b', token: 'secret-token' })
    await controller.configure()
    expect(controller.getSnapshot().token).toBe('')
    expect(api.configurePromptSync).toHaveBeenCalledOnce()
    await controller.sync()
    expect(api.syncPromptVault).toHaveBeenCalledWith({
      allowCreateBranch: false,
      allowLikelySecrets: false
    })
  })
})
