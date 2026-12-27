import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { PromptFileConflict } from '@devhub/shared'
import { parsePromptConflictIndex } from './prompt-conflict-index'
import type { PromptGitRunner } from './prompt-git-runner'
import { hasPendingPromptConflict } from './prompt-sync-operations'

export async function readPromptConflicts(
  dataDir: string,
  git: PromptGitRunner
): Promise<PromptFileConflict[]> {
  if (!(await hasPendingPromptConflict(dataDir))) return []
  const stage = await activePromptConflictCandidate(dataDir)
  const result = await git.run(stage, ['ls-files', '--unmerged', '-z'])
  if (result.code !== 0) throw new Error('Unable to inspect prompt conflicts')
  const entries = parsePromptConflictIndex(result.stdout)
  return Promise.all(
    entries.map(async (entry) => {
      const version = async (number: 1 | 2 | 3): Promise<string | null> => {
        if (!entry.stages.includes(number)) return null
        const content = await git.run(stage, ['show', `:${number}:${entry.path}`])
        if (
          content.code !== 0 ||
          content.stdout.includes('\0') ||
          content.stdout.includes('\ufffd')
        ) {
          throw new Error('Unable to read prompt conflict content')
        }
        return content.stdout
      }
      const [base, local, remote] = await Promise.all([version(1), version(2), version(3)])
      return { path: entry.path, base, local, remote }
    })
  )
}

export async function activePromptConflictCandidate(dataDir: string): Promise<string> {
  const proposal = join(dataDir, 'prompt-vault.resolution')
  try {
    const info = await lstat(proposal)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid conflict proposal')
    return proposal
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return join(dataDir, 'prompt-vault.next')
  }
}
