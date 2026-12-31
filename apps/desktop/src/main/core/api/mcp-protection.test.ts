import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { expect, it } from 'vitest'
import { DevhubError } from '@devhub/shared'
import { createMcpApi } from './mcp-api'

it('preserves a protected-port failure through the MCP API', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-protection-'))
  try {
    const api = createMcpApi(
      root,
      root,
      async () => ({}),
      async () => {
        throw new DevhubError('PORT_RELEASE_FAILED', '端口保护阻止停止：受保护端口 8080')
      }
    )
    await expect(api.importMcpServers('codex')).rejects.toMatchObject({
      code: 'PORT_RELEASE_FAILED',
      message: expect.stringContaining('受保护端口 8080')
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
