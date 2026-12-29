import { chmod, mkdtemp, mkdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createClientPromptManager } from './prompt-clients'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

it('imports, switches and restores each client independently across restarts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-client-prompts-'))
  roots.push(root)
  const homeDir = join(root, 'home')
  const dataDir = join(root, 'data')
  await mkdir(join(homeDir, '.claude'), { recursive: true })
  await mkdir(join(homeDir, '.codex'), { recursive: true })
  const claude = join(homeDir, '.claude', 'CLAUDE.md')
  const codex = join(homeDir, '.codex', 'AGENTS.md')
  await writeFile(claude, 'original claude\n')
  await writeFile(codex, 'original codex\n')
  let manager = createClientPromptManager({ homeDir, dataDir })
  expect(await manager.read('claude')).toBe('original claude\n')
  await manager.activate('claude', 'first', 'rendered one')
  await manager.activate('codex', 'second', 'codex text')
  await manager.activate('claude', 'third', 'rendered two')
  manager = createClientPromptManager({ homeDir, dataDir })
  expect((await manager.list()).map((entry) => entry.activeId)).toEqual(['third', 'second'])
  expect(await readFile(claude, 'utf8')).toBe('rendered two')
  await manager.deactivate('claude')
  expect(await readFile(claude, 'utf8')).toBe('original claude\n')
  expect(await readFile(codex, 'utf8')).toBe('codex text')
  await manager.deactivate('codex')
  expect(await readFile(codex, 'utf8')).toBe('original codex\n')
})

it('preserves external edits and refuses switching or restoring changed files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-client-prompts-'))
  roots.push(root)
  const homeDir = join(root, 'home')
  const dataDir = join(root, 'data')
  const file = join(homeDir, '.codex', 'AGENTS.md')
  await mkdir(join(homeDir, '.codex'), { recursive: true })
  await writeFile(file, 'original')
  const manager = createClientPromptManager({ homeDir, dataDir })
  await manager.activate('codex', 'first', 'managed')
  await writeFile(file, 'external edit')
  expect((await manager.list())[1]?.status).toBe('changed')
  await expect(manager.activate('codex', 'second', 'replacement')).rejects.toThrow(/changed/)
  await expect(manager.deactivate('codex')).rejects.toThrow(/changed/)
  expect(await readFile(file, 'utf8')).toBe('external edit')
  await manager.release('codex')
  expect(await readFile(file, 'utf8')).toBe('external edit')
  expect((await manager.list())[1]?.status).toBe('unmanaged')
  await manager.activate('codex', 'second', 'replacement')
  await manager.deactivate('codex')
  expect(await readFile(file, 'utf8')).toBe('external edit')
})

it.skipIf(process.platform === 'win32')(
  'rejects symlink targets and preserves the linked file',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-client-prompts-'))
    roots.push(root)
    const homeDir = join(root, 'home')
    const target = join(root, 'outside')
    await mkdir(join(homeDir, '.codex'), { recursive: true })
    await writeFile(target, 'untouched')
    await symlink(target, join(homeDir, '.codex', 'AGENTS.md'))
    const manager = createClientPromptManager({ homeDir, dataDir: join(root, 'data') })
    await expect(manager.activate('codex', 'first', 'replacement')).rejects.toThrow(/symlink/)
    expect(await readFile(target, 'utf8')).toBe('untouched')
  }
)

it('restores an absent file after multiple activations', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-client-prompts-'))
  roots.push(root)
  const homeDir = join(root, 'home')
  const manager = createClientPromptManager({ homeDir, dataDir: join(root, 'data') })
  await manager.activate('codex', 'first', 'first')
  await manager.activate('codex', 'second', 'second')
  await manager.deactivate('codex')
  await expect(stat(join(homeDir, '.codex', 'AGENTS.md'))).rejects.toMatchObject({ code: 'ENOENT' })
})

it('serializes competing activations and retains the first original file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-client-prompts-'))
  roots.push(root)
  const homeDir = join(root, 'home')
  const file = join(homeDir, '.codex', 'AGENTS.md')
  await mkdir(join(homeDir, '.codex'), { recursive: true })
  await writeFile(file, 'original')
  const manager = createClientPromptManager({ homeDir, dataDir: join(root, 'data') })
  await Promise.all([
    manager.activate('codex', 'first', 'first'),
    manager.activate('codex', 'second', 'second')
  ])
  expect(await readFile(file, 'utf8')).toBe('second')
  await manager.deactivate('codex')
  expect(await readFile(file, 'utf8')).toBe('original')
})

it('does not recreate an externally deleted instruction file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-client-prompts-'))
  roots.push(root)
  const homeDir = join(root, 'home')
  const file = join(homeDir, '.codex', 'AGENTS.md')
  await mkdir(join(homeDir, '.codex'), { recursive: true })
  await writeFile(file, 'original')
  const manager = createClientPromptManager({ homeDir, dataDir: join(root, 'data') })
  await manager.activate('codex', 'first', 'managed')
  await rm(file)
  expect((await manager.list())[1]?.status).toBe('changed')
  await expect(manager.deactivate('codex')).rejects.toThrow(/changed/)
  await manager.release('codex')
  await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' })
})

it.skipIf(process.platform === 'win32')(
  'preserves original instructions when writing fails',
  async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-client-prompts-'))
    roots.push(root)
    const homeDir = join(root, 'home')
    const dir = join(homeDir, '.codex')
    const file = join(dir, 'AGENTS.md')
    await mkdir(dir, { recursive: true })
    await writeFile(file, 'original')
    const manager = createClientPromptManager({ homeDir, dataDir: join(root, 'data') })
    await chmod(dir, 0o500)
    try {
      await expect(manager.activate('codex', 'first', 'replacement')).rejects.toThrow()
      expect(await readFile(file, 'utf8')).toBe('original')
    } finally {
      await chmod(dir, 0o700)
    }
    expect((await manager.list())[1]?.status).toBe('unmanaged')
  }
)
