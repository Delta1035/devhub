import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  unlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual, promisify } from 'node:util'
import { z } from 'zod'
import { DevhubError, mcpServerSchema, type McpClient, type McpServer } from '@devhub/shared'
import { updateClaudeMcp } from './mcp-json'

const exec = promisify(execFile)
const entriesSchema = z.record(z.string(), z.unknown())
const codexItemSchema = z
  .object({ name: z.string(), enabled: z.boolean(), transport: z.record(z.string(), z.unknown()) })
  .passthrough()

export interface ClientEntry {
  server: McpServer | null
  raw: unknown
}
export interface McpAdapter {
  read(client: McpClient): Promise<Record<string, ClientEntry>>
  write(
    client: McpClient,
    server: McpServer,
    enabled: boolean,
    expected: unknown | null
  ): Promise<unknown | null>
}

export type McpCommandRunner = (
  file: string,
  args: string[],
  options: { env: NodeJS.ProcessEnv; cwd: string }
) => Promise<{ stdout: string }>

export function createMcpAdapter(
  homeDir: string,
  resolveEnv: () => Promise<NodeJS.ProcessEnv> = async () => process.env,
  runCommand: McpCommandRunner = (file, args, options) =>
    exec(file, args, { ...options, timeout: 20000, maxBuffer: 4 * 1024 * 1024, windowsHide: true })
): McpAdapter {
  const paths = {
    claude: join(homeDir, '.claude.json'),
    codex: join(homeDir, '.codex', 'config.toml')
  }
  async function file(client: McpClient): Promise<string | null> {
    try {
      const info = await lstat(paths[client])
      if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024)
        throw new Error('MCP_CONFIG_UNSAFE')
      const handle = await open(
        paths[client],
        constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW)
      )
      try {
        const opened = await handle.stat()
        if (!opened.isFile() || opened.size > 2 * 1024 * 1024) throw new Error('MCP_CONFIG_UNSAFE')
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
          await handle.readFile()
        )
      } finally {
        await handle.close()
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }
  async function stage<T>(source: string | null, work: (dir: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(tmpdir(), 'devhub-mcp-'))
    try {
      await writeFile(join(dir, 'config.toml'), source ?? '', { mode: 0o600 })
      return await work(dir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
  async function codex(dir: string, args: string[]): Promise<string> {
    const env = { ...(await resolveEnv()), CODEX_HOME: dir }
    try {
      const command = process.platform === 'win32' ? 'cmd.exe' : 'codex'
      const params =
        process.platform === 'win32' ? ['/d', '/s', '/c', `codex ${args.join(' ')}`] : args
      const result = await runCommand(command, params, { env, cwd: dir })
      return result.stdout
    } catch (error) {
      if (error instanceof DevhubError) throw error
      throw new Error('MCP_CODEX_CLI_FAILED', { cause: error })
    }
  }
  async function codexList(dir: string): Promise<Record<string, ClientEntry>> {
    const items = z
      .array(codexItemSchema)
      .parse(JSON.parse(await codex(dir, ['mcp', 'list', '--json'])))
    const result: Record<string, ClientEntry> = Object.create(null)
    for (const item of items) {
      if (
        !/^[A-Za-z0-9_][A-Za-z0-9_-]{0,99}$/.test(item.name) ||
        ['__proto__', 'constructor', 'prototype'].includes(item.name)
      )
        continue
      const raw = JSON.parse(await codex(dir, ['mcp', 'get', item.name, '--json'])) as unknown
      result[item.name] = { raw, server: fromCodex(item, raw) }
    }
    return result
  }
  async function parse(
    client: McpClient,
    source: string | null
  ): Promise<Record<string, ClientEntry>> {
    if (client === 'codex') return stage(source, codexList)
    const doc = source === null ? {} : entriesSchema.parse(JSON.parse(source))
    const servers = doc.mcpServers === undefined ? {} : entriesSchema.parse(doc.mcpServers)
    return Object.fromEntries(
      Object.entries(servers).map(([name, raw]) => [name, { raw, server: fromClaude(name, raw) }])
    )
  }
  async function replace(client: McpClient, before: string | null, after: string): Promise<void> {
    const target = paths[client]
    await mkdir(dirname(target), { recursive: true })
    const temp = join(dirname(target), `.devhub-mcp-${randomUUID()}.tmp`)
    try {
      const mode = before === null ? 0o600 : (await lstat(target)).mode & 0o777
      await writeFile(temp, after, { mode, flag: 'wx' })
      if ((await file(client)) !== before) throw new Error('MCP_CONFIG_CHANGED')
      await rename(temp, target)
    } finally {
      await unlink(temp).catch(() => undefined)
    }
  }
  return {
    async read(client) {
      return parse(client, await file(client))
    },
    async write(client, server, enabled, expected) {
      const before = await file(client)
      const entries = await parse(client, before)
      const existing = entries[server.name]?.raw ?? null
      if (JSON.stringify(existing) !== JSON.stringify(expected))
        throw new Error('MCP_CONFIG_CHANGED')
      let after: string
      if (client === 'claude') {
        after = updateClaudeMcp(before, server.name, enabled ? toClaude(server) : null)
      } else {
        if (server.transport === 'sse') throw new Error('MCP_CODEX_SSE_UNSUPPORTED')
        after = await stage(before, async (dir) => {
          const config = join(dir, 'config.toml')
          if (enabled)
            await writeFile(config, (before ?? '') + '\n' + toToml(server), { mode: 0o600 })
          else await codex(dir, ['mcp', 'remove', server.name])
          const updated = await codexList(dir)
          for (const [name, entry] of Object.entries(entries)) {
            if (
              name !== server.name &&
              JSON.stringify(updated[name]?.raw) !== JSON.stringify(entry.raw)
            )
              throw new Error('MCP_CONFIG_CHANGED')
          }
          if (
            enabled
              ? !isDeepStrictEqual(updated[server.name]?.server, server)
              : Boolean(updated[server.name])
          )
            throw new Error('MCP_CONFIG_INVALID')
          return readFile(config, 'utf8')
        })
      }
      const updated = await parse(client, after)
      if (enabled && !isDeepStrictEqual(updated[server.name]?.server, server))
        throw new Error('MCP_CONFIG_INVALID')
      await replace(client, before, after)
      return updated[server.name]?.raw ?? null
    }
  }
}

function fromClaude(name: string, raw: unknown): McpServer | null {
  const parsed = entriesSchema.safeParse(raw)
  if (!parsed.success) return null
  const data = parsed.data
  const type = data.type ?? 'stdio'
  const allowed = type === 'stdio' ? ['type', 'command', 'args', 'env'] : ['type', 'url', 'headers']
  if (Object.keys(data).some((key) => !allowed.includes(key))) return null
  const candidate =
    type === 'stdio'
      ? {
          name,
          transport: 'stdio',
          command: data.command,
          args: data.args ?? [],
          env: data.env ?? {}
        }
      : { name, transport: type, url: data.url, headers: data.headers ?? {} }
  const result = mcpServerSchema.safeParse(candidate)
  return result.success ? result.data : null
}

function fromCodex(item: z.infer<typeof codexItemSchema>, raw: unknown): McpServer | null {
  const details = entriesSchema.safeParse(raw)
  if (
    !details.success ||
    !item.enabled ||
    details.data.enabled_tools != null ||
    details.data.disabled_tools != null ||
    item.startup_timeout_sec != null ||
    item.tool_timeout_sec != null
  )
    return null
  const supportedDetails = [
    'name',
    'enabled',
    'disabled_reason',
    'transport',
    'enabled_tools',
    'disabled_tools',
    'startup_timeout_sec',
    'tool_timeout_sec'
  ]
  if (Object.keys(details.data).some((key) => !supportedDetails.includes(key))) return null
  const t = item.transport
  if (t.type === 'stdio') {
    if (
      Object.keys(t).some(
        (key) => !['type', 'command', 'args', 'env', 'env_vars', 'cwd'].includes(key)
      )
    )
      return null
    if (t.cwd != null || (Array.isArray(t.env_vars) && t.env_vars.length)) return null
    const parsed = mcpServerSchema.safeParse({
      name: item.name,
      transport: 'stdio',
      command: t.command,
      args: t.args ?? [],
      env: t.env ?? {}
    })
    return parsed.success ? parsed.data : null
  }
  if (t.type === 'streamable_http') {
    if (
      Object.keys(t).some(
        (key) =>
          ![
            'type',
            'url',
            'bearer_token_env_var',
            'http_headers',
            'env_http_headers',
            'http_headers_helper_env_vars',
            'http_headers_helper'
          ].includes(key)
      )
    )
      return null
    if (
      t.bearer_token_env_var != null ||
      t.env_http_headers != null ||
      t.http_headers_helper != null ||
      (Array.isArray(t.http_headers_helper_env_vars) && t.http_headers_helper_env_vars.length)
    )
      return null
    const parsed = mcpServerSchema.safeParse({
      name: item.name,
      transport: 'http',
      url: t.url,
      headers: t.http_headers ?? {}
    })
    return parsed.success ? parsed.data : null
  }
  return null
}

function toClaude(server: McpServer): unknown {
  return server.transport === 'stdio'
    ? { type: 'stdio', command: server.command, args: server.args, env: server.env }
    : { type: server.transport, url: server.url, headers: server.headers }
}

function toToml(server: McpServer): string {
  const name = JSON.stringify(server.name)
  const head = `[mcp_servers.${name}]\n`
  if (server.transport === 'stdio') {
    const env = Object.entries(server.env)
      .map(([key, value]) => `${JSON.stringify(key)} = ${JSON.stringify(value)}`)
      .join('\n')
    return (
      head +
      `command = ${JSON.stringify(server.command)}\nargs = ${JSON.stringify(server.args)}\n` +
      (env ? `\n[mcp_servers.${name}.env]\n${env}\n` : '')
    )
  }
  const headers = Object.entries(server.headers)
    .map(([key, value]) => `${JSON.stringify(key)} = ${JSON.stringify(value)}`)
    .join('\n')
  return (
    head +
    `url = ${JSON.stringify(server.url)}\n` +
    (headers ? `\n[mcp_servers.${name}.http_headers]\n${headers}\n` : '')
  )
}
