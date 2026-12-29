import { expect, it, vi } from 'vitest'
import { createPromptClientController } from './prompt-client-controller'

it('refreshes client status after applying and surfaces errors without claiming success', async () => {
  const api = {
    listPromptClients: vi.fn().mockResolvedValue([]),
    importClientPrompt: vi.fn(),
    activateClientPrompt: vi.fn().mockResolvedValue(undefined),
    deactivateClientPrompt: vi.fn().mockRejectedValue(new Error('文件已变化')),
    releaseClientPrompt: vi.fn()
  }
  const controller = createPromptClientController(api)
  const prompt = {
    schemaVersion: 1 as const,
    id: 'id',
    title: 'Test',
    type: 'other',
    tags: [],
    scope: { kind: 'global' as const },
    variables: [{ name: 'name', required: true }],
    favorite: false,
    createdAt: '',
    updatedAt: '',
    body: '{{name}}'
  }
  await controller.activate('codex', prompt, { name: 'value' })
  expect(api.activateClientPrompt).toHaveBeenCalledWith('codex', 'id', { name: 'value' })
  expect(api.listPromptClients).toHaveBeenCalledOnce()
  expect(controller.getSnapshot().message).toBe('已应用到客户端')
  await controller.deactivate('codex')
  expect(controller.getSnapshot().error).toBe('文件已变化')
  expect(controller.getSnapshot().message).toBeNull()
  await controller.activate('codex', prompt, {})
  expect(controller.getSnapshot().error).toContain('name')
  expect(api.activateClientPrompt).toHaveBeenCalledOnce()
})
