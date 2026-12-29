import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import {
  mcpClientSchema,
  mcpServerSchema,
  type McpClient,
  type McpImportResult,
  type McpServer,
  type McpServerView
} from '@devhub/shared'
import { createMcpAdapter, type McpAdapter } from './mcp-adapters'

const entrySchema = z
  .object({
    server: mcpServerSchema,
    bindings: z
      .object({
        claude: z.record(z.string(), z.unknown()).nullable(),
        codex: z.record(z.string(), z.unknown()).nullable()
      })
      .strict(),
    pending: z
      .object({ client: mcpClientSchema, enabled: z.boolean() })
      .strict()
      .nullable()
      .optional()
  })
  .strict()
const storeSchema = z.array(entrySchema).max(1000)
type Entry = z.infer<typeof entrySchema>
interface McpService {
  list(): Promise<McpServerView[]>
  save(server: McpServer, expected: McpServer | null): Promise<void>
  delete(name: string): Promise<void>
  import(client: McpClient): Promise<McpImportResult>
  enable(name: string, client: McpClient, enabled: boolean): Promise<void>
  release(name: string, client: McpClient): Promise<void>
}

export function createMcpService(
  dataDir: string,
  homeDir: string,
  adapter: McpAdapter = createMcpAdapter(homeDir)
): McpService {
  const path = join(dataDir, 'mcp-servers.json')
  let queue: Promise<unknown> = Promise.resolve()
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation, operation)
    queue = result.catch(() => undefined)
    return result
  }
  async function load(): Promise<Entry[]> {
    let raw: string
    try {
      raw = await readFile(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    const entries = storeSchema.parse(JSON.parse(raw))
    let changed = false
    for (const entry of entries) {
      if (!entry.pending) continue
      const { client } = entry.pending
      const current = (await adapter.read(client))[entry.server.name]
      const before = entry.bindings[client]
      if (!isDeepStrictEqual(current?.raw ?? null, before)) continue
      entry.pending = null
      changed = true
    }
    if (changed) await persist(entries)
    return entries
  }
  async function persist(entries: Entry[]): Promise<void> {
    await mkdir(dataDir, { recursive: true })
    const temp = `${path}.${randomUUID()}.tmp`
    try {
      await writeFile(temp, JSON.stringify(storeSchema.parse(entries), null, 2), {
        mode: 0o600,
        flag: 'wx'
      })
      await rename(temp, path)
    } finally {
      await unlink(temp).catch(() => undefined)
    }
  }
  return {
    list: (): Promise<McpServerView[]> =>
      serial(async () =>
        (await load()).map(({ server, bindings, pending }) => ({
          server,
          enabled: { claude: bindings.claude !== null, codex: bindings.codex !== null },
          attention: pending?.client ?? null
        }))
      ),
    save: (input: McpServer, reference: McpServer | null): Promise<void> =>
      serial(async () => {
        const server = mcpServerSchema.parse(input)
        const entries = await load()
        const existing = entries.find((entry) => entry.server.name === server.name)
        const expected = z.union([mcpServerSchema, z.null()]).parse(reference)
        if (
          expected === null
            ? Boolean(existing)
            : !existing || !isDeepStrictEqual(existing.server, expected)
        )
          throw new Error('MCP_LIBRARY_CHANGED')
        if (existing?.pending) throw new Error('MCP_PENDING_OPERATION')
        if (existing && (existing.bindings.claude !== null || existing.bindings.codex !== null))
          throw new Error('MCP_DISABLE_BEFORE_EDIT')
        if (existing) existing.server = server
        else entries.push({ server, bindings: { claude: null, codex: null } })
        await persist(entries)
      }),
    delete: (input: string): Promise<void> =>
      serial(async () => {
        const name = z.string().max(100).parse(input)
        const entries = await load()
        const entry = entries.find((item) => item.server.name === name)
        if (!entry) throw new Error('MCP_NOT_FOUND')
        if (entry.pending) throw new Error('MCP_PENDING_OPERATION')
        if (entry.bindings.claude !== null || entry.bindings.codex !== null)
          throw new Error('MCP_DISABLE_BEFORE_DELETE')
        await persist(entries.filter((item) => item.server.name !== name))
      }),
    import: (input: McpClient): Promise<McpImportResult> =>
      serial(async () => {
        const client = mcpClientSchema.parse(input)
        const found = await adapter.read(client)
        const entries = await load()
        let imported = 0
        let skipped = 0
        for (const { server, raw } of Object.values(found)) {
          if (!server) {
            skipped++
            continue
          }
          const existing = entries.find((entry) => entry.server.name === server.name)
          if (existing) {
            if (
              existing.pending ||
              existing.bindings[client] !== null ||
              !isDeepStrictEqual(existing.server, server)
            ) {
              skipped++
              continue
            }
            existing.bindings[client] = z.record(z.string(), z.unknown()).parse(raw)
          } else {
            const bindings = { claude: null, codex: null } as Entry['bindings']
            bindings[client] = z.record(z.string(), z.unknown()).parse(raw)
            entries.push({ server, bindings })
          }
          imported++
        }
        if (imported) await persist(entries)
        return { imported, skipped }
      }),
    enable: (inputName: string, inputClient: McpClient, inputEnabled: boolean): Promise<void> =>
      serial(async () => {
        const name = z.string().max(100).parse(inputName)
        const client = mcpClientSchema.parse(inputClient)
        const enabled = z.boolean().parse(inputEnabled)
        const entries = await load()
        const entry = entries.find((item) => item.server.name === name)
        if (!entry) throw new Error('MCP_NOT_FOUND')
        if (entry.pending) throw new Error('MCP_PENDING_OPERATION')
        if ((entry.bindings[client] !== null) === enabled) return
        entry.pending = { client, enabled }
        await persist(entries)
        const result = await adapter.write(
          client,
          entry.server,
          enabled,
          entry.bindings[client] ?? null
        )
        entry.bindings[client] =
          result === null ? null : z.record(z.string(), z.unknown()).parse(result)
        entry.pending = null
        await persist(entries)
      }),
    release: (inputName: string, inputClient: McpClient): Promise<void> =>
      serial(async () => {
        const name = z.string().max(100).parse(inputName)
        const client = mcpClientSchema.parse(inputClient)
        const entries = await load()
        const entry = entries.find((item) => item.server.name === name)
        if (!entry) throw new Error('MCP_NOT_FOUND')
        if (entry.pending && entry.pending.client !== client)
          throw new Error('MCP_PENDING_OPERATION')
        entry.bindings[client] = null
        entry.pending = null
        await persist(entries)
      })
  }
}
