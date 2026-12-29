import { expect, it } from 'vitest'
import { mcpServerSchema } from './mcp'

it('validates transport, names and URL credentials', () => {
  expect(
    mcpServerSchema.safeParse({
      name: '__proto__',
      transport: 'stdio',
      command: 'node',
      args: [],
      env: {}
    }).success
  ).toBe(false)
  expect(
    mcpServerSchema.safeParse({
      name: 'test',
      transport: 'http',
      url: 'https://user:secret@example.com/mcp',
      headers: {}
    }).success
  ).toBe(false)
  expect(
    mcpServerSchema.safeParse({
      name: 'test',
      transport: 'http',
      url: 'https://example.com/mcp',
      headers: {}
    }).success
  ).toBe(true)
})
