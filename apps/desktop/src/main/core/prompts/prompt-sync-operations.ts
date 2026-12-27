import { randomUUID } from 'node:crypto'
import { cp, link, lstat, mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { containsLikelyPromptSecret } from '@devhub/shared'
import type { PromptGitRunner } from './prompt-git-runner'
import { createPromptStore } from './prompt-store'
import { promptSyncConfigSchema, type PromptSyncConfig } from './prompt-sync-config'
import type { PromptSyncOperations } from './prompt-sync-engine'
import { createPromptTransaction } from './prompt-transaction'
import { validatePromptVault } from './prompt-vault-validation'
import { snapshotPromptVault } from './prompt-vault-snapshot'

const sessionSchema = z
  .object({ version: z.literal(1), phase: z.enum(['staged', 'retained', 'merging', 'conflict']) })
  .strict()
type Session = z.infer<typeof sessionSchema>

export async function hasPendingPromptConflict(dataDir: string): Promise<boolean> {
  const path = join(dataDir, 'prompt-sync-session.json')
  try {
    const info = await lstat(path)
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('Invalid sync session')
    const record = sessionSchema.parse(JSON.parse(await readFile(path, 'utf8')))
    if (record.phase !== 'merging' && record.phase !== 'conflict') return false
    const candidate = await lstat(join(dataDir, 'prompt-vault.next'))
    if (!candidate.isDirectory() || candidate.isSymbolicLink())
      throw new Error('Invalid sync candidate')
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

interface SyncDeps {
  dataDir: string
  config: PromptSyncConfig
  git: PromptGitRunner
  token?: string
  allowCreateBranch?: boolean
  allowLikelySecrets?: boolean
}

export function createPromptSyncOperations({
  dataDir,
  config: input,
  git,
  token,
  allowCreateBranch = false,
  allowLikelySecrets = false
}: SyncDeps): PromptSyncOperations {
  const config = promptSyncConfigSchema.parse(input)
  const root = join(dataDir, 'prompt-vault')
  const stage = join(dataDir, 'prompt-vault.next')
  const sessionPath = join(dataDir, 'prompt-sync-session.json')
  let hasHead = false
  let hasRemote = false
  let originalSnapshot: string | null = null
  let publishedHead: string | null = null

  async function exists(path: string): Promise<boolean> {
    try {
      await lstat(path)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }

  const transaction = createPromptTransaction(
    dataDir,
    validatePromptVault,
    rename,
    'next',
    async (backup) => {
      if (originalSnapshot === null || (await snapshotPromptVault(backup)) !== originalSnapshot) {
        throw new Error('The local vault changed during synchronization')
      }
    }
  )
  async function session(): Promise<Session | null> {
    try {
      const info = await lstat(sessionPath)
      if (!info.isFile() || info.isSymbolicLink()) throw new Error('Invalid sync session')
      return sessionSchema.parse(JSON.parse(await readFile(sessionPath, 'utf8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  async function writeSession(phase: Session['phase']): Promise<void> {
    const temporary = join(dataDir, `.prompt-sync-${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, JSON.stringify({ version: 1, phase }), { flag: 'wx' })
      await rename(temporary, sessionPath)
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }

  async function ensureManifest(): Promise<void> {
    const manifest = join(root, 'devhub-prompts.yaml')
    const temporary = join(root, `.manifest-${randomUUID()}.tmp`)
    if (await exists(manifest)) return
    try {
      await writeFile(temporary, 'schemaVersion: 1\n', { flag: 'wx' })
      try {
        await link(temporary, manifest)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }

  async function command(cwd: string, args: string[], credential = false): Promise<string> {
    const result = await git.run(cwd, args, credential ? token : undefined)
    if (result.code !== 0) throw new Error('Git operation failed')
    return result.stdout
  }

  async function checkSecrets(path: string): Promise<void> {
    const prompts = await createPromptStore(path).list()
    if (
      !allowLikelySecrets &&
      prompts.some((prompt) => containsLikelyPromptSecret(prompt.body, prompt.variables))
    ) {
      throw new Error('Prompt vault may contain a secret')
    }
  }

  return {
    async recover() {
      await transaction.recover()
      const previous = await session()
      const stageExists = await exists(stage)
      if (!previous) {
        if (stageExists) throw new Error('Untracked sync candidate exists')
        return undefined
      }
      if (!stageExists) {
        await unlink(sessionPath)
        return undefined
      }
      if (previous.phase === 'merging' || previous.phase === 'conflict') return 'conflict'
      await validatePromptVault(root)
      const info = await lstat(stage)
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid sync candidate')
      await rm(stage, { recursive: true })
      await unlink(sessionPath)
      return undefined
    },
    async commitLocal() {
      await mkdir(join(root, 'prompts'), { recursive: true })
      await ensureManifest()
      await validatePromptVault(root)
      await checkSecrets(root)
      if (!(await exists(join(root, '.git')))) await git.init(root)
      const head = await git.run(root, ['rev-parse', '--verify', 'HEAD'])
      hasHead = head.code === 0
      if (
        !hasHead &&
        (await createPromptStore(root).list()).length === 0 &&
        (await readFile(join(root, 'devhub-prompts.yaml'), 'utf8')) === 'schemaVersion: 1\n'
      )
        return
      await command(root, ['add', '-A', '-f', '--', '.'])
      const changes = await git.run(root, ['diff', '--cached', '--quiet'])
      if (changes.code === 1) {
        await command(root, ['commit', '--no-gpg-sign', '-m', 'Update DevHub prompt vault'])
        hasHead = true
      } else if (changes.code !== 0) throw new Error('Unable to inspect local changes')
    },
    async stage() {
      if (await exists(stage)) throw new Error('Sync candidate already exists')
      await validatePromptVault(root)
      originalSnapshot = await snapshotPromptVault(root)
      await writeSession('staged')
      await cp(root, stage, {
        recursive: true,
        errorOnExist: true,
        force: false,
        verbatimSymlinks: true
      })
    },
    async fetch() {
      await writeSession('retained')
      const ref = `refs/heads/${config.branch}`
      const output = await command(
        stage,
        ['ls-remote', '--heads', '--', config.remoteUrl, ref],
        true
      )
      hasRemote = output
        .split('\n')
        .some((line) => /^[0-9a-f]{40,64}\t/.test(line) && line.endsWith(`\t${ref}`))
      if (!hasRemote && !allowCreateBranch) throw new Error('Remote branch is missing')
      if (hasRemote) await command(stage, ['fetch', '--no-tags', '--', config.remoteUrl, ref], true)
    },
    async merge() {
      await writeSession('merging')
      if (hasRemote && !hasHead) {
        await command(stage, ['checkout', '-B', 'devhub', 'FETCH_HEAD', '--force'])
      } else if (hasRemote) {
        const result = await git.run(stage, ['merge', '--no-edit', 'FETCH_HEAD'])
        if (result.code !== 0) {
          const conflicts = await command(stage, ['ls-files', '--unmerged', '-z'])
          if (!conflicts) throw new Error('Unable to merge remote branch')
          await writeSession('conflict')
          return 'conflict'
        }
      } else if (!hasHead) {
        await command(stage, ['add', '-A', '-f', '--', '.'])
        await command(stage, ['commit', '--no-gpg-sign', '-m', 'Initialize DevHub prompt vault'])
      }
      try {
        await validatePromptVault(stage)
      } catch {
        await writeSession('conflict')
        return 'conflict'
      }
      return 'clean'
    },
    async validate() {
      await validatePromptVault(stage)
      await checkSecrets(stage)
    },
    async publish() {
      await transaction.publish()
      const head = (await command(root, ['rev-parse', '--verify', 'HEAD'])).trim()
      if (!/^[a-f0-9]{40,64}$/.test(head)) throw new Error('Invalid published Git commit')
      publishedHead = head
      await unlink(sessionPath)
    },
    async push() {
      if (!publishedHead) throw new Error('No published Git commit')
      await command(
        root,
        ['push', '--', config.remoteUrl, `${publishedHead}:refs/heads/${config.branch}`],
        true
      )
    }
  }
}
