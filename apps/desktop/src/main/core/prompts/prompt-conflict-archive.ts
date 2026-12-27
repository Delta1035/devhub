import { randomUUID } from 'node:crypto'
import { lstat, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { hasPendingPromptConflict } from './prompt-sync-operations'
import { createPromptTransaction } from './prompt-transaction'
import { validatePromptVault } from './prompt-vault-validation'

export async function archivePromptConflict(dataDir: string): Promise<string> {
  await createPromptTransaction(dataDir, validatePromptVault).recover()
  if (!(await hasPendingPromptConflict(dataDir))) throw new Error('No pending prompt conflict')
  const candidate = join(dataDir, 'prompt-vault.next')
  const info = await lstat(candidate)
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid conflict candidate')
  await validatePromptVault(join(dataDir, 'prompt-vault'))
  const archive = join(dataDir, `prompt-vault-conflict-${randomUUID()}`)
  const proposal = join(dataDir, 'prompt-vault.resolution')
  try {
    const proposalInfo = await lstat(proposal)
    if (!proposalInfo.isDirectory() || proposalInfo.isSymbolicLink())
      throw new Error('Invalid conflict proposal')
    await rename(proposal, `${archive}-proposal`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  await rename(candidate, archive)
  await unlink(join(dataDir, 'prompt-sync-session.json'))
  return archive
}
