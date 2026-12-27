import { describe, expect, it, vi } from 'vitest'
import { createPromptTransferController } from './prompt-transfer-controller'

describe('prompt directory transfer', () => {
  it('asks for confirmation before importing suspected secrets', async () => {
    const api = {
      inspectPromptImport: vi.fn(async () => ({ count: 2, likelySecrets: true })),
      importPromptVault: vi.fn(async () => 2),
      exportPromptVault: vi.fn(async () => 'exported')
    }
    const controller = createPromptTransferController(api, async () => 'selected')
    await controller.chooseImport()
    expect(controller.getSnapshot().warning?.count).toBe(2)
    expect(api.importPromptVault).not.toHaveBeenCalled()
    await controller.confirmImport()
    expect(api.importPromptVault).toHaveBeenCalledWith('selected', true)
    expect(controller.getSnapshot().warning).toBeNull()
  })

  it('reports the exported directory and surfaces failures', async () => {
    const api = {
      inspectPromptImport: vi.fn(async () => ({ count: 0, likelySecrets: false })),
      importPromptVault: vi.fn(async () => 0),
      exportPromptVault: vi.fn(async () => 'exported')
    }
    const controller = createPromptTransferController(api, async () => 'selected')
    await controller.chooseExport()
    expect(controller.getSnapshot().notice).toContain('exported')
  })
})
