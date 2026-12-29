import { expect, it, vi } from 'vitest'
import { createMcpController, parseMcpDraft } from './mcp-controller'

it('validates a stdio draft and preserves arguments and environment', () => {
  expect(
    parseMcpDraft({
      name: 'server',
      transport: 'stdio',
      command: 'node',
      args: 'first\nsecond',
      url: '',
      variables: '{"VAR":"value"}'
    })
  ).toEqual({
    name: 'server',
    transport: 'stdio',
    command: 'node',
    args: ['first', 'second'],
    env: { VAR: 'value' }
  })
  expect(() =>
    parseMcpDraft({
      name: 'bad name',
      transport: 'http',
      command: '',
      args: '',
      url: 'https://example.com',
      variables: '{}'
    })
  ).toThrow()
})

it('refreshes after importing and reports failures without reporting success', async () => {
  const api = {
    listMcpServers: vi.fn().mockResolvedValue([]),
    saveMcpServer: vi.fn(),
    deleteMcpServer: vi.fn(),
    importMcpServers: vi.fn().mockResolvedValue({ imported: 2, skipped: 1 }),
    setMcpServerEnabled: vi.fn().mockRejectedValue(new Error('配置已改变')),
    releaseMcpServer: vi.fn()
  }
  const controller = createMcpController(api)
  await controller.import('claude')
  expect(controller.getSnapshot().message).toBe('已导入 2 项，跳过 1 项')
  await controller.toggle('server', 'codex', true)
  expect(controller.getSnapshot().error).toBe('配置已改变')
  expect(controller.getSnapshot().message).toBeNull()
})
