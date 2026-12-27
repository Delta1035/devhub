import { describe, expect, it, vi } from 'vitest'
import { createPromptConflictController } from './prompt-conflict-controller'

describe('prompt conflict decisions', () => {
  it('requires a choice for each conflict and submits manual text literally', async () => {
    const api = {
      listPromptSyncConflicts: vi.fn(async () => ({
        files: [{ path: 'prompts/a.md', base: 'base', local: 'local', remote: 'remote' }],
        duplicates: []
      })),
      resolvePromptSyncConflicts: vi.fn(async () => ({ status: 'unconfigured' as const }))
    }
    const controller = createPromptConflictController(api)
    await controller.load()
    await controller.submit()
    expect(api.resolvePromptSyncConflicts).not.toHaveBeenCalled()
    controller.setFileChoice('prompts/a.md', 'manual')
    controller.setFileContent('prompts/a.md', 'merged {{literal}}')
    await controller.submit()
    expect(api.resolvePromptSyncConflicts).toHaveBeenCalledWith({
      decisions: [{ path: 'prompts/a.md', choice: 'manual', content: 'merged {{literal}}' }],
      duplicateDecisions: [],
      allowLikelySecrets: false
    })
  })
})
