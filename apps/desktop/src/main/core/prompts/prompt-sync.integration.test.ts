import { execFileSync } from 'node:child_process'
import { appendFile, mkdtemp, mkdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { renderPromptTemplate } from '@devhub/shared'
import { createPromptApi } from '../api/prompt-api'
import type { RepositoryService } from '../repositories/repository-service'
import type { CredentialVault } from '../repositories/types'
import type { PromptGitResult, PromptGitRunner } from './prompt-git-runner'
import { createPromptStore } from './prompt-store'
import { createPromptSyncEngine } from './prompt-sync-engine'
import { createPromptSyncOperations } from './prompt-sync-operations'
import { readPromptConflicts } from './prompt-conflicts'
import { readPromptDuplicateConflicts } from './prompt-duplicate-conflicts'
import { resolvePromptFileConflicts } from './prompt-conflict-resolution'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

const remoteUrl = 'https://example.com/team/vault.git'
function localRunner(remote: string): PromptGitRunner {
  function invoke(cwd: string, args: string[]): PromptGitResult {
    const mapped = args.map((arg) => (arg === remoteUrl ? remote : arg))
    try {
      const stdout = execFileSync(
        'git',
        [
          '-c',
          'protocol.file.allow=always',
          '-c',
          'user.name=DevHub Test',
          '-c',
          'user.email=test@example.com',
          ...mapped
        ],
        { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
      )
      return { code: 0, stdout }
    } catch (error) {
      const result = error as { status?: number; stdout?: string | Buffer }
      return { code: result.status ?? 1, stdout: String(result.stdout ?? '') }
    }
  }
  return {
    async init(cwd) {
      const result = invoke(cwd, ['init', '--initial-branch=devhub'])
      if (result.code !== 0) throw new Error('git init failed')
    },
    async run(cwd, args) {
      return invoke(cwd, args)
    }
  }
}

describe('Git prompt synchronization', () => {
  it('uses the public core API across two devices and recovers a retained conflict', async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-sync-api-'))
    roots.push(root)
    const remote = join(root, 'remote.git')
    const first = join(root, 'first')
    const second = join(root, 'second')
    await mkdir(first)
    await mkdir(second)
    execFileSync('git', ['init', '--bare', '--initial-branch=main', remote], {
      stdio: 'ignore',
      windowsHide: true
    })
    const repositories = { list: async () => [] } as unknown as RepositoryService
    const makeVault = (): CredentialVault => {
      const values = new Map<string, string>()
      return {
        get: async (key) => values.get(key) ?? null,
        set: async (key, value) => {
          values.set(key, value)
        },
        delete: async (key) => {
          values.delete(key)
        }
      }
    }
    const firstVault = makeVault()
    const secondVault = makeVault()
    let firstApi = createPromptApi(
      first,
      repositories,
      () => undefined,
      firstVault,
      localRunner(remote)
    )
    const secondApi = createPromptApi(
      second,
      repositories,
      () => undefined,
      secondVault,
      localRunner(remote)
    )
    const config = {
      remoteUrl,
      branch: 'main',
      auth: 'https' as const,
      token: 'private-test-token'
    }
    await firstApi.configurePromptSync(config)
    await secondApi.configurePromptSync(config)
    const document = {
      schemaVersion: 1 as const,
      id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
      title: 'API prompt',
      type: 'review',
      tags: [],
      scope: { kind: 'global' as const },
      variables: [{ name: 'code', required: true }],
      favorite: false,
      createdAt: '2026-12-26T10:00:00.000Z',
      updatedAt: '2026-12-26T10:00:00.000Z',
      body: 'Review {{code}}'
    }
    await firstApi.savePrompt(document)
    expect((await firstApi.syncPromptVault({ allowCreateBranch: true })).status).toBe('synced')
    expect((await secondApi.syncPromptVault()).status).toBe('synced')
    expect(
      renderPromptTemplate((await secondApi.listPrompts())[0]!.document.body, document.variables, {
        code: 'example'
      })
    ).toBe('Review example')
    await firstApi.savePrompt({ ...document, body: 'First {{code}}' })
    await secondApi.savePrompt({ ...document, body: 'Second {{code}}' })
    expect((await secondApi.syncPromptVault()).status).toBe('synced')
    expect((await firstApi.syncPromptVault()).status).toBe('conflict')
    firstApi = createPromptApi(
      first,
      repositories,
      () => undefined,
      firstVault,
      localRunner(remote)
    )
    expect((await firstApi.getPromptSyncState()).status).toBe('conflict')
    const conflicts = await firstApi.listPromptSyncConflicts()
    expect(conflicts.files).toHaveLength(1)
    expect(
      (
        await firstApi.resolvePromptSyncConflicts({
          decisions: [{ path: conflicts.files[0]!.path, choice: 'remote' }],
          duplicateDecisions: []
        })
      ).status
    ).toBe('synced')
    expect((await firstApi.listPrompts())[0]?.document.body).toBe('Second {{code}}')
    await firstApi.recordPromptUse(document.id)
    expect(await readFile(join(first, 'prompt-sync.json'), 'utf8')).not.toContain(
      'private-test-token'
    )
    expect(await readFile(join(first, 'prompt-vault', '.git', 'config'), 'utf8')).not.toContain(
      'private-test-token'
    )
  })
  it('pushes an initial vault and fetches it onto a new device', async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-sync-integration-'))
    roots.push(root)
    const remote = join(root, 'remote.git')
    const first = join(root, 'first')
    const second = join(root, 'second')
    await mkdir(first)
    await mkdir(second)
    execFileSync('git', ['init', '--bare', '--initial-branch=main', remote], {
      stdio: 'ignore',
      windowsHide: true
    })
    const document = {
      schemaVersion: 1 as const,
      id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
      title: 'Shared',
      type: 'review',
      tags: [],
      scope: { kind: 'global' as const },
      variables: [],
      favorite: false,
      createdAt: '2026-12-26T10:00:00.000Z',
      updatedAt: '2026-12-26T10:00:00.000Z',
      body: 'hello'
    }
    await createPromptStore(join(first, 'prompt-vault')).save(document)
    const config = { remoteUrl, branch: 'main', auth: 'https' as const }
    const firstSync = createPromptSyncEngine(
      createPromptSyncOperations({
        dataDir: first,
        config,
        git: localRunner(remote),
        allowCreateBranch: true
      })
    )
    expect(await firstSync.sync()).toEqual({ status: 'synced' })
    const secondSync = createPromptSyncEngine(
      createPromptSyncOperations({ dataDir: second, config, git: localRunner(remote) })
    )
    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    expect(await createPromptStore(join(second, 'prompt-vault')).list()).toEqual([document])
    const headBefore = execFileSync('git', ['--git-dir', remote, 'rev-parse', 'refs/heads/main'], {
      encoding: 'utf8',
      windowsHide: true
    })
    expect(await firstSync.sync()).toEqual({ status: 'synced' })
    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    expect(
      execFileSync('git', ['--git-dir', remote, 'rev-parse', 'refs/heads/main'], {
        encoding: 'utf8',
        windowsHide: true
      })
    ).toBe(headBefore)

    const firstStore = createPromptStore(join(first, 'prompt-vault'))
    const secondStore = createPromptStore(join(second, 'prompt-vault'))
    await firstStore.save({ ...document, body: 'first device change' })
    await secondStore.save({ ...document, body: 'second device change' })
    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    expect(await firstSync.sync()).toEqual({ status: 'conflict' })
    expect((await firstStore.list())[0]?.body).toBe('first device change')
    expect((await secondStore.list())[0]?.body).toBe('second device change')
    expect(await firstSync.sync()).toEqual({ status: 'conflict' })
    const conflicts = await readPromptConflicts(first, localRunner(remote))
    expect(conflicts).toHaveLength(1)
    expect(conflicts[0]?.local).toContain('first device change')
    expect(conflicts[0]?.remote).toContain('second device change')
    const external = { ...document, id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f72', title: 'External' }
    await firstStore.save(external)
    await appendFile(
      join(first, 'prompt-vault', '.git', 'info', 'exclude'),
      `\nprompts/${external.id}.md\n`
    )
    await expect(
      resolvePromptFileConflicts({
        dataDir: first,
        config,
        git: localRunner(remote),
        decisions: [{ path: conflicts[0]!.path, choice: 'remote' }]
      })
    ).rejects.toThrow(/changed/i)
    expect((await firstStore.list()).some((prompt) => prompt.id === external.id)).toBe(true)
    await firstStore.delete(external.id)
    await expect(
      resolvePromptFileConflicts({
        dataDir: first,
        config,
        git: localRunner(remote),
        decisions: [{ path: conflicts[0]!.path, choice: 'manual', content: 'invalid front matter' }]
      })
    ).rejects.toThrow()
    expect((await firstStore.list())[0]?.body).toBe('first device change')
    const resolved = await resolvePromptFileConflicts({
      dataDir: first,
      config,
      git: localRunner(remote),
      decisions: [{ path: conflicts[0]!.path, choice: 'remote' }]
    })
    expect(resolved.status).toBe('synced')
    expect((await firstStore.list())[0]?.body).toBe('second device change')

    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    await firstStore.save({ ...document, body: 'edited while remote deletes' })
    await secondStore.delete(document.id)
    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    expect(await firstSync.sync()).toEqual({ status: 'conflict' })
    const deletion = await readPromptConflicts(first, localRunner(remote))
    expect(deletion).toHaveLength(1)
    expect(deletion[0]?.local).toContain('edited while remote deletes')
    expect(deletion[0]?.remote).toBeNull()
    expect(
      await resolvePromptFileConflicts({
        dataDir: first,
        config,
        git: localRunner(remote),
        decisions: [{ path: deletion[0]!.path, choice: 'remote' }]
      })
    ).toEqual({ status: 'synced' })
    expect(await firstStore.list()).toEqual([])
  })

  it('detects the same prompt ID created under different paths on two devices', async () => {
    const root = await mkdtemp(join(tmpdir(), 'devhub-sync-duplicate-'))
    roots.push(root)
    const remote = join(root, 'remote.git')
    const first = join(root, 'first')
    const second = join(root, 'second')
    await mkdir(first)
    await mkdir(second)
    execFileSync('git', ['init', '--bare', '--initial-branch=main', remote], {
      stdio: 'ignore',
      windowsHide: true
    })
    const config = { remoteUrl, branch: 'main', auth: 'https' as const }
    const firstSync = createPromptSyncEngine(
      createPromptSyncOperations({
        dataDir: first,
        config,
        git: localRunner(remote),
        allowCreateBranch: true
      })
    )
    const secondSync = createPromptSyncEngine(
      createPromptSyncOperations({ dataDir: second, config, git: localRunner(remote) })
    )
    expect(await firstSync.sync()).toEqual({ status: 'synced' })
    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    const document = {
      schemaVersion: 1 as const,
      id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
      title: 'First',
      type: 'review',
      tags: [],
      scope: { kind: 'global' as const },
      variables: [],
      favorite: false,
      createdAt: '2026-12-26T10:00:00.000Z',
      updatedAt: '2026-12-26T10:00:00.000Z',
      body: 'first'
    }
    const { rename } = await import('node:fs/promises')
    const firstPrompts = join(first, 'prompt-vault', 'prompts')
    const secondPrompts = join(second, 'prompt-vault', 'prompts')
    await createPromptStore(join(first, 'prompt-vault')).save(document)
    await rename(join(firstPrompts, `${document.id}.md`), join(firstPrompts, 'first.md'))
    await createPromptStore(join(second, 'prompt-vault')).save({
      ...document,
      title: 'Second',
      body: 'second'
    })
    await rename(join(secondPrompts, `${document.id}.md`), join(secondPrompts, 'second.md'))
    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    expect(await firstSync.sync()).toEqual({ status: 'conflict' })
    const duplicates = await readPromptDuplicateConflicts(first, localRunner(remote))
    expect(duplicates).toHaveLength(1)
    expect(duplicates[0]?.id).toBe(document.id)
    expect(duplicates[0]?.paths.sort()).toEqual(['prompts/first.md', 'prompts/second.md'])
    expect(
      duplicates[0]?.versions.some(
        (version) => version.source === 'local' && version.content.includes('first')
      )
    ).toBe(true)
    expect(
      duplicates[0]?.versions.some(
        (version) => version.source === 'remote' && version.content.includes('second')
      )
    ).toBe(true)
    expect(
      await resolvePromptFileConflicts({
        dataDir: first,
        config,
        git: localRunner(remote),
        decisions: [],
        duplicateDecisions: [{ id: document.id, choice: 'local' }]
      })
    ).toEqual({ status: 'synced' })
    expect((await createPromptStore(join(first, 'prompt-vault')).list())[0]?.body).toBe('first')

    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    await rename(join(firstPrompts, 'first.md'), join(firstPrompts, 'local-name.md'))
    await rename(join(secondPrompts, 'first.md'), join(secondPrompts, 'remote-name.md'))
    expect(await secondSync.sync()).toEqual({ status: 'synced' })
    expect(await firstSync.sync()).toEqual({ status: 'conflict' })
    const renames = await readPromptConflicts(first, localRunner(remote))
    expect(renames.length).toBeGreaterThan(0)
    const renameResult = await resolvePromptFileConflicts({
      dataDir: first,
      config,
      git: localRunner(remote),
      decisions: renames.map((conflict) => ({ path: conflict.path, choice: 'local' as const }))
    })
    expect(renameResult).toEqual({ status: 'synced' })
    expect((await createPromptStore(join(first, 'prompt-vault')).list())[0]?.id).toBe(document.id)
  })
})
