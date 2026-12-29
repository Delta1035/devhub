import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createMcpService } from './mcp-service'
import { createMcpAdapter } from './mcp-adapters'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})
const available = (() => {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', ['codex'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()
const example = {
  name: 'sample',
  transport: 'stdio' as const,
  command: 'node',
  args: ['server.js'],
  env: { EXAMPLE: 'value' }
}

it('imports Claude servers, preserves unrelated configuration and blocks external edits', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
  roots.push(root)
  const home = join(root, 'home')
  await mkdir(home)
  const file = join(home, '.claude.json')
  await writeFile(
    file,
    JSON.stringify({
      theme: 'dark',
      mcpServers: {
        sample: { type: 'stdio', command: 'node', args: ['server.js'], env: { EXAMPLE: 'value' } },
        other: { type: 'unsupported', value: 1 }
      }
    })
  )
  const service = createMcpService(join(root, 'data'), home)
  expect(await service.import('claude')).toEqual({ imported: 1, skipped: 1 })
  expect((await service.list())[0]).toMatchObject({
    server: example,
    enabled: { claude: true, codex: false }
  })
  const edited = JSON.parse(await readFile(file, 'utf8')) as {
    mcpServers: Record<string, { command?: string }>
  }
  edited.mcpServers.sample!.command = 'changed'
  await writeFile(file, JSON.stringify(edited))
  await expect(service.enable('sample', 'claude', false)).rejects.toThrow('MCP_CONFIG_CHANGED')
  expect(JSON.parse(await readFile(file, 'utf8')).mcpServers.sample.command).toBe('changed')
  await service.release('sample', 'claude')
  expect((await service.list())[0]?.enabled.claude).toBe(false)
  expect(JSON.parse(await readFile(file, 'utf8')).mcpServers.sample.command).toBe('changed')
})

it('enables and disables Claude servers while preserving unmanaged entries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
  roots.push(root)
  const home = join(root, 'home')
  await mkdir(home)
  const file = join(home, '.claude.json')
  await writeFile(
    file,
    JSON.stringify({ theme: 'dark', mcpServers: { outside: { command: 'other' } } })
  )
  const service = createMcpService(join(root, 'data'), home)
  await service.save(example, null)
  await expect(service.save({ ...example, command: 'duplicate' }, null)).rejects.toThrow(
    'MCP_LIBRARY_CHANGED'
  )
  await service.enable('sample', 'claude', true)
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
    theme: 'dark',
    mcpServers: { outside: { command: 'other' }, sample: { command: 'node' } }
  })
  await expect(service.save({ ...example, command: 'changed' }, example)).rejects.toThrow(
    'MCP_DISABLE_BEFORE_EDIT'
  )
  await service.enable('sample', 'claude', false)
  expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
    theme: 'dark',
    mcpServers: { outside: { command: 'other' } }
  })
})

it('preserves unrelated JSON text and large numbers while editing Claude MCP entries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
  roots.push(root)
  const home = join(root, 'home')
  await mkdir(home)
  const file = join(home, '.claude.json')
  const tricky = JSON.stringify('a,}"b')
  const untouched = `"large":90071992547409931234, "nested":{"raw":[${tricky}, 12345678901234567890]}`
  const other = '"outside":{"value":90071992547409931234,"command":"other"}'
  await writeFile(file, `{ ${untouched}, "mcpServers": {${other}} }`)
  const service = createMcpService(join(root, 'data'), home)
  await service.save(example, null)
  await service.enable('sample', 'claude', true)
  expect(await readFile(file, 'utf8')).toContain(untouched)
  expect(await readFile(file, 'utf8')).toContain(other)
  await service.enable('sample', 'claude', false)
  expect(await readFile(file, 'utf8')).toContain(untouched)
  expect(await readFile(file, 'utf8')).toContain(other)
})

it('refuses ambiguous duplicate MCP keys without rewriting the file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
  roots.push(root)
  const home = join(root, 'home')
  await mkdir(home)
  const file = join(home, '.claude.json')
  const original = '{"mcpServers":{"other":{"command":"a"},"other":{"command":"b"}}}'
  await writeFile(file, original)
  const service = createMcpService(join(root, 'data'), home)
  await service.save(example, null)
  await expect(service.enable('sample', 'claude', true)).rejects.toThrow('MCP_CONFIG_INVALID')
  expect(await readFile(file, 'utf8')).toBe(original)
})

it('rejects invalid UTF-8 without changing client bytes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
  roots.push(root)
  const home = join(root, 'home')
  await mkdir(home)
  const file = join(home, '.claude.json')
  const original = Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d])
  await writeFile(file, original)
  const service = createMcpService(join(root, 'data'), home)
  await service.save(example, null)
  await expect(service.enable('sample', 'claude', true)).rejects.toThrow()
  expect(await readFile(file)).toEqual(original)
})

it('does not silently discard a JSON byte-order mark', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
  roots.push(root)
  const home = join(root, 'home')
  await mkdir(home)
  const file = join(home, '.claude.json')
  const original = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from('{"mcpServers":{}}')
  ])
  await writeFile(file, original)
  const service = createMcpService(join(root, 'data'), home)
  await service.save(example, null)
  await expect(service.enable('sample', 'claude', true)).rejects.toThrow()
  expect(await readFile(file)).toEqual(original)
})

it.skipIf(process.platform === 'win32')(
  'rejects symlinked client files without modifying their targets',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
    roots.push(root)
    const home = join(root, 'home')
    await mkdir(home)
    const target = join(root, 'outside.json')
    await writeFile(target, '{"mcpServers":{}}')
    await symlink(target, join(home, '.claude.json'))
    const service = createMcpService(join(root, 'data'), home)
    await service.save(example, null)
    await expect(service.enable('sample', 'claude', true)).rejects.toThrow('MCP_CONFIG_UNSAFE')
    expect(await readFile(target, 'utf8')).toBe('{"mcpServers":{}}')
  }
)

it.runIf(available)(
  'uses the real Codex CLI to write and remove TOML without changing unrelated settings',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
    roots.push(root)
    const home = join(root, 'home')
    await mkdir(join(home, '.codex'), { recursive: true })
    const file = join(home, '.codex', 'config.toml')
    await writeFile(
      file,
      '# keep this comment\nmodel = "example"\n\n[mcp_servers.outside]\ncommand = "other"\n'
    )
    let resolutions = 0
    const adapter = createMcpAdapter(home, async () => {
      resolutions++
      return process.env
    })
    const service = createMcpService(join(root, 'data'), home, adapter)
    await service.save(example, null)
    await service.enable('sample', 'codex', true)
    const enabled = await readFile(file, 'utf8')
    expect(enabled).toContain('# keep this comment')
    expect(enabled).toContain('[mcp_servers.outside]')
    expect((await service.list())[0]?.enabled.codex).toBe(true)
    await service.enable('sample', 'codex', false)
    const disabled = await readFile(file, 'utf8')
    expect(disabled).toContain('# keep this comment')
    expect(disabled).toContain('[mcp_servers.outside]')
    expect(disabled).not.toContain('mcp_servers.sample')
    expect(disabled).not.toContain('mcp_servers."sample"')
    expect(resolutions).toBeGreaterThan(0)
  },
  60000
)

it('rejects duplicate and invalid service names without modifying client data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
  roots.push(root)
  const home = join(root, 'home')
  await mkdir(home)
  const file = join(home, '.claude.json')
  await writeFile(file, JSON.stringify({ mcpServers: { sample: { command: 'unmanaged' } } }))
  const service = createMcpService(join(root, 'data'), home)
  await service.save(example, null)
  await expect(service.enable('sample', 'claude', true)).rejects.toThrow('MCP_CONFIG_CHANGED')
  expect(JSON.parse(await readFile(file, 'utf8')).mcpServers.sample.command).toBe('unmanaged')
})

it('preserves an uncertain operation and lets the user reimport its actual client state', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
  roots.push(root)
  const home = join(root, 'home')
  const data = join(root, 'data')
  await mkdir(home)
  const real = createMcpAdapter(home)
  const failing = {
    read: real.read,
    async write(...args: Parameters<typeof real.write>) {
      await real.write(...args)
      throw new Error('simulated interruption after real file write')
    }
  }
  const service = createMcpService(data, home, failing)
  await service.save(example, null)
  await expect(service.enable('sample', 'claude', true)).rejects.toThrow()
  const restarted = createMcpService(data, home)
  expect((await restarted.list())[0]).toMatchObject({
    attention: 'claude',
    enabled: { claude: false }
  })
  expect(
    JSON.parse(await readFile(join(home, '.claude.json'), 'utf8')).mcpServers.sample.command
  ).toBe('node')
  await restarted.release('sample', 'claude')
  expect(await restarted.import('claude')).toEqual({ imported: 1, skipped: 0 })
  expect((await restarted.list())[0]).toMatchObject({ attention: null, enabled: { claude: true } })
})

it.runIf(available)(
  'imports supported Codex entries and skips options that cannot be round-tripped',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
    roots.push(root)
    const home = join(root, 'home')
    await mkdir(join(home, '.codex'), { recursive: true })
    const file = join(home, '.codex', 'config.toml')
    const original =
      '[mcp_servers.basic]\ncommand = "node"\n\n[mcp_servers.advanced]\ncommand = "node"\nenabled_tools = ["allowed"]\n'
    await writeFile(file, original)
    const service = createMcpService(join(root, 'data'), home)
    expect(await service.import('codex')).toEqual({ imported: 1, skipped: 1 })
    expect((await service.list())[0]?.server.name).toBe('basic')
    expect(await readFile(file, 'utf8')).toBe(original)
  },
  60000
)

it.runIf(available)(
  'round-trips an HTTP server through both real client adapters',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-mcp-test-'))
    roots.push(root)
    const home = join(root, 'home')
    await mkdir(join(home, '.codex'), { recursive: true })
    const server = {
      name: 'remote',
      transport: 'http' as const,
      url: 'https://example.com/mcp',
      headers: { 'X-Test': 'value' }
    }
    const service = createMcpService(join(root, 'data'), home)
    await service.save(server, null)
    await service.enable('remote', 'claude', true)
    await service.enable('remote', 'codex', true)
    const claude = JSON.parse(await readFile(join(home, '.claude.json'), 'utf8'))
    expect(claude.mcpServers.remote).toMatchObject({
      type: 'http',
      url: server.url,
      headers: server.headers
    })
    expect((await service.list())[0]?.enabled).toEqual({ claude: true, codex: true })
    await service.enable('remote', 'claude', false)
    await service.enable('remote', 'codex', false)
    expect((await service.list())[0]?.enabled).toEqual({ claude: false, codex: false })
  },
  60000
)
