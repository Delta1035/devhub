import { randomUUID } from 'node:crypto'
import { cp, lstat, mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  containsLikelyPromptSecret,
  type PromptConflictDecision,
  type PromptDuplicateDecision
} from '@devhub/shared'
import { z } from 'zod'
import { archivePromptConflict } from './prompt-conflict-archive'
import { decodePrompt } from './prompt-codec'
import { validatePromptConflictPath } from './prompt-conflict-index'
import { activePromptConflictCandidate, readPromptConflicts } from './prompt-conflicts'
import { readPromptDuplicateConflicts } from './prompt-duplicate-conflicts'
import type { PromptGitRunner } from './prompt-git-runner'
import { promptSyncConfigSchema, type PromptSyncConfig } from './prompt-sync-config'
import type { PromptSyncResult } from './prompt-sync-engine'
import { createPromptTransaction } from './prompt-transaction'
import { snapshotPromptVault } from './prompt-vault-snapshot'
import {
  scanPromptFiles,
  validatePromptVault,
  validatePromptVaultShape
} from './prompt-vault-validation'

const decisionSchema = z
  .object({
    path: z.string().min(1).max(4096),
    choice: z.enum(['local', 'remote', 'manual']),
    content: z
      .string()
      .max(4 * 1024 * 1024)
      .nullable()
      .optional()
  })
  .strict()
const duplicateDecisionSchema = z
  .object({
    id: z.uuid(),
    choice: z.enum(['local', 'remote', 'manual']),
    path: z.string().max(4096).optional(),
    content: z
      .string()
      .max(4 * 1024 * 1024)
      .nullable()
      .optional()
  })
  .strict()
export const promptConflictResolutionInputSchema = z
  .object({
    decisions: z.array(decisionSchema).max(500),
    duplicateDecisions: z.array(duplicateDecisionSchema).max(500),
    allowLikelySecrets: z.boolean().optional()
  })
  .strict()

interface ResolutionDeps {
  dataDir: string
  config: PromptSyncConfig
  git: PromptGitRunner
  decisions: PromptConflictDecision[]
  duplicateDecisions?: PromptDuplicateDecision[]
  token?: string
  allowLikelySecrets?: boolean
}

export async function resolvePromptFileConflicts({
  dataDir,
  config: input,
  git,
  decisions: raw,
  duplicateDecisions: rawDuplicates = [],
  token,
  allowLikelySecrets = false
}: ResolutionDeps): Promise<PromptSyncResult> {
  const config = promptSyncConfigSchema.parse(input)
  const decisions = z.array(decisionSchema).max(500).parse(raw)
  const duplicateDecisions = z.array(duplicateDecisionSchema).max(500).parse(rawDuplicates)
  const original = join(dataDir, 'prompt-vault')
  const stage = join(dataDir, 'prompt-vault.next')
  const resolution = join(dataDir, 'prompt-vault.resolution')
  const conflicts = await readPromptConflicts(dataDir, git)
  const duplicates = await readPromptDuplicateConflicts(dataDir, git)
  if (conflicts.length === 0 && duplicates.length === 0)
    throw new Error('No conflicts available for automatic resolution')
  const byPath = new Map(decisions.map((decision) => [decision.path, decision]))
  if (
    byPath.size !== decisions.length ||
    byPath.size !== conflicts.length ||
    conflicts.some((conflict) => !byPath.has(conflict.path))
  ) {
    throw new Error('Every conflict must have exactly one resolution')
  }
  const byId = new Map(duplicateDecisions.map((decision) => [decision.id, decision]))
  if (
    byId.size !== duplicateDecisions.length ||
    byId.size !== duplicates.length ||
    duplicates.some((conflict) => !byId.has(conflict.id))
  ) {
    throw new Error('Every duplicate ID must have exactly one resolution')
  }
  await validatePromptVault(original)
  await validatePromptVaultShape(stage)
  const mergeHead = await git.run(stage, ['rev-parse', '--verify', 'MERGE_HEAD'])
  const [rootHead, stageHead, status] = await Promise.all([
    git.run(original, ['rev-parse', '--verify', 'HEAD']),
    git.run(stage, ['rev-parse', '--verify', mergeHead.code === 0 ? 'HEAD' : 'ORIG_HEAD']),
    git.run(original, ['status', '--porcelain', '-z', '--untracked-files=all', '--ignored'])
  ])
  if (
    rootHead.code !== 0 ||
    stageHead.code !== 0 ||
    rootHead.stdout !== stageHead.stdout ||
    status.code !== 0 ||
    status.stdout
  ) {
    throw new Error('The local vault changed since the conflict was captured')
  }
  const originalSnapshot = await snapshotPromptVault(original)
  const active = await activePromptConflictCandidate(dataDir)
  let source = active
  try {
    const info = await lstat(resolution)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid previous resolution')
    const archive = join(dataDir, `prompt-vault-proposal-${randomUUID()}`)
    await rename(resolution, archive)
    if (active === resolution) source = archive
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  await cp(source, resolution, {
    recursive: true,
    errorOnExist: true,
    force: false,
    verbatimSymlinks: true
  })
  async function replaceFile(relative: string, content: string | null): Promise<void> {
    validatePromptConflictPath(relative)
    const path = join(resolution, ...relative.split('/'))
    if (content === null) {
      await unlink(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
      return
    }
    await mkdir(dirname(path), { recursive: true })
    const temporary = join(dirname(path), `.prompt-resolution-${randomUUID()}.tmp`)
    try {
      await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' })
      await rename(temporary, path)
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }
  for (const conflict of conflicts) {
    const decision = byPath.get(conflict.path)!
    validatePromptConflictPath(conflict.path)
    if (decision.choice === 'manual' && !Object.hasOwn(decision, 'content'))
      throw new Error('Manual resolution requires content')
    const content =
      decision.choice === 'local'
        ? conflict.local
        : decision.choice === 'remote'
          ? conflict.remote
          : decision.content
    if (content === undefined) throw new Error('Invalid manual resolution')
    await replaceFile(conflict.path, content)
  }
  for (const duplicate of duplicates) {
    const decision = byId.get(duplicate.id)!
    let selected: { path: string; content: string } | null
    if (decision.choice === 'manual') {
      if (!Object.hasOwn(decision, 'content')) throw new Error('Manual resolution requires content')
      if (decision.content === null) selected = null
      else if (
        decision.content !== undefined &&
        decision.path &&
        duplicate.paths.includes(decision.path)
      )
        selected = { path: decision.path, content: decision.content }
      else throw new Error('Invalid manual duplicate resolution')
    } else {
      const matching = duplicate.versions.filter(
        (version) =>
          version.source === decision.choice && (!decision.path || decision.path === version.path)
      )
      if (matching.length !== 1) throw new Error('Select a specific duplicate version')
      selected = matching[0]!
    }
    if (selected && decodePrompt(selected.content, selected.path).prompt.id !== duplicate.id) {
      throw new Error('The merged prompt must retain its original ID')
    }
    for (const path of duplicate.paths) await replaceFile(path, null)
    if (selected) await replaceFile(selected.path, selected.content)
  }
  await validatePromptVaultShape(resolution)
  const files = await scanPromptFiles(resolution)
  const documents = files.map((file) => file.document)
  if (
    !allowLikelySecrets &&
    documents.some((prompt) => containsLikelyPromptSecret(prompt.body, prompt.variables))
  ) {
    throw new Error('Prompt vault may contain a secret')
  }
  const added = await git.run(resolution, ['add', '-A', '-f', '--', '.'])
  if (added.code !== 0) throw new Error('Unable to stage conflict resolutions')
  const remaining = await git.run(resolution, ['ls-files', '--unmerged', '-z'])
  if (remaining.code !== 0 || remaining.stdout) throw new Error('Unresolved conflicts remain')
  if (new Set(documents.map((document) => document.id)).size !== documents.length)
    return { status: 'conflict' }
  await validatePromptVault(resolution)
  const diff = await git.run(resolution, ['diff', '--cached', '--quiet'])
  const mergeInProgress = await git.run(resolution, ['rev-parse', '--verify', 'MERGE_HEAD'])
  if (diff.code !== 0 && diff.code !== 1) throw new Error('Unable to inspect conflict resolutions')
  if (diff.code === 1 || mergeInProgress.code === 0) {
    const commit = await git.run(resolution, [
      'commit',
      '--no-gpg-sign',
      '-m',
      'Resolve DevHub prompt conflicts'
    ])
    if (commit.code !== 0) throw new Error('Unable to commit conflict resolutions')
  }
  await validatePromptVault(resolution)
  await createPromptTransaction(
    dataDir,
    validatePromptVault,
    rename,
    'resolution',
    async (backup) => {
      if ((await snapshotPromptVault(backup)) !== originalSnapshot)
        throw new Error('The local vault changed during conflict resolution')
    }
  ).publish()
  const head = await git.run(original, ['rev-parse', '--verify', 'HEAD'])
  const publishedHead = head.stdout.trim()
  if (head.code !== 0 || !/^[a-f0-9]{40,64}$/.test(publishedHead))
    throw new Error('Invalid published Git commit')
  await archivePromptConflict(dataDir)
  const push = await git.run(
    original,
    ['push', '--', config.remoteUrl, `${publishedHead}:refs/heads/${config.branch}`],
    token
  )
  return push.code === 0 ? { status: 'synced' } : { status: 'error', phase: 'push' }
}
