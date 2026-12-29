import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { toIpcResult } from '../api-result'
import { createMcpApi } from './mcp-api'

it('validates client input without leaking sensitive values through IPC errors', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-api-'))
  try {
    const api = createMcpApi(join(root, 'data'), join(root, 'home'))
    const token = 'sensitive-example-value'
    const result = await toIpcResult('saveMcpServer', () =>
      api.saveMcpServer(
        { name: 'invalid name', transport: 'stdio', command: token, args: [], env: {} },
        null
      )
    )
    expect(result.ok).toBe(false)
    expect(JSON.stringify(result).includes(token)).toBe(false)
    expect(await api.listMcpServers()).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
