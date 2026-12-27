import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPromptStore } from './prompt-store'
import { archivePromptConflict } from './prompt-conflict-archive'
import { createPromptSyncEngine } from './prompt-sync-engine'
import { createPromptSyncOperations, hasPendingPromptConflict } from './prompt-sync-operations'
import type { PromptGitRunner } from './prompt-git-runner'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function fixture(conflict: boolean, offlineOnce = false, body = 'local') {
  const dataDir = await mkdtemp(join(tmpdir(), 'devhub-sync-'))
  roots.push(dataDir)
  const root = join(dataDir, 'prompt-vault')
  const store = createPromptStore(root)
  await store.save({
    schemaVersion: 1,
    id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
    title: 'Test',
    type: 'review',
    tags: [],
    scope: { kind: 'global' },
    variables: [],
    favorite: false,
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:00:00.000Z',
    body
  })
  const calls: string[] = []
  const git: PromptGitRunner = {
    init: async (cwd) => {
      await mkdir(join(cwd, '.git'))
      await writeFile(join(cwd, '.git', 'config'), '')
    },
    run: async (_cwd, args) => {
      calls.push(args[0]!)
      if (args[0] === 'rev-parse') return { code: 0, stdout: `${'a'.repeat(40)}\n` }
      if (args[0] === 'ls-remote' && offlineOnce) {
        offlineOnce = false
        return { code: 1, stdout: '' }
      }
      if (args[0] === 'ls-remote')
        return { code: 0, stdout: `${'a'.repeat(40)}\trefs/heads/main\n` }
      if (args[0] === 'merge' && conflict) return { code: 1, stdout: '' }
      if (args[0] === 'ls-files' && conflict) return { code: 0, stdout: 'conflict\0' }
      if (args[0] === 'diff') return { code: 1, stdout: '' }
      return { code: 0, stdout: '' }
    }
  }
  const operations = createPromptSyncOperations({
    dataDir,
    git,
    config: { remoteUrl: 'https://example.com/team/vault.git', branch: 'main', auth: 'https' }
  })
  return { dataDir, root, calls, operations, engine: createPromptSyncEngine(operations) }
}

describe('prompt synchronization operations', () => {
  it('publishes the validated candidate before pushing', async () => {
    const { dataDir, root, calls, engine } = await fixture(false)
    expect(await engine.sync()).toEqual({ status: 'synced' })
    expect(calls.indexOf('fetch')).toBeGreaterThan(calls.indexOf('commit'))
    expect(calls.at(-1)).toBe('push')
    expect(
      await readFile(join(root, 'prompts', '018f4f31-0cb2-7e8d-a2bb-5fc441834f71.md'), 'utf8')
    ).toContain('local')
    await expect(stat(join(dataDir, 'prompt-vault.next'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('preserves both working copies and never pushes a conflicted merge', async () => {
    const { dataDir, root, calls, engine } = await fixture(true)
    expect(await engine.sync()).toEqual({ status: 'conflict' })
    expect(calls).not.toContain('push')
    expect(await hasPendingPromptConflict(dataDir)).toBe(true)
    expect(await engine.sync()).toEqual({ status: 'conflict' })
    expect((await stat(join(dataDir, 'prompt-vault.next'))).isDirectory()).toBe(true)
    expect(
      await readFile(join(root, 'prompts', '018f4f31-0cb2-7e8d-a2bb-5fc441834f71.md'), 'utf8')
    ).toContain('local')
  })

  it('retries an interrupted fetch without losing the local vault', async () => {
    const { root, calls, engine } = await fixture(false, true)
    expect(await engine.sync()).toEqual({ status: 'error', phase: 'fetch' })
    expect(
      await readFile(join(root, 'prompts', '018f4f31-0cb2-7e8d-a2bb-5fc441834f71.md'), 'utf8')
    ).toContain('local')
    expect(await engine.sync()).toEqual({ status: 'synced' })
    expect(calls.filter((call) => call === 'ls-remote')).toHaveLength(2)
  })

  it('archives a conflict without changing the original vault', async () => {
    const { dataDir, root, engine } = await fixture(true)
    expect(await engine.sync()).toEqual({ status: 'conflict' })
    const archive = await archivePromptConflict(dataDir)
    expect((await stat(archive)).isDirectory()).toBe(true)
    expect(await hasPendingPromptConflict(dataDir)).toBe(false)
    expect(
      await readFile(join(root, 'prompts', '018f4f31-0cb2-7e8d-a2bb-5fc441834f71.md'), 'utf8')
    ).toContain('local')
  })

  it('blocks synchronization before commit and network access when a likely secret is present', async () => {
    const { calls, engine } = await fixture(false, false, 'password = "longpassword123"')
    expect(await engine.sync()).toEqual({ status: 'error', phase: 'commit' })
    expect(calls).not.toContain('commit')
    expect(calls).not.toContain('ls-remote')
  })

  it('preserves an external edit made while the candidate is prepared', async () => {
    const { root, calls, operations } = await fixture(false)
    await operations.recover()
    await operations.commitLocal()
    await operations.stage()
    await operations.fetch()
    expect(await operations.merge()).toBe('clean')
    await operations.validate()
    const file = join(root, 'prompts', '018f4f31-0cb2-7e8d-a2bb-5fc441834f71.md')
    await writeFile(file, (await readFile(file, 'utf8')).replace('local', 'external edit'))
    await expect(operations.publish()).rejects.toThrow(/changed/i)
    expect(await readFile(file, 'utf8')).toContain('external edit')
    expect(calls).not.toContain('push')
  })
})
