import type { PromptDuplicateConflict } from '@devhub/shared'
import { decodePrompt } from './prompt-codec'
import { validatePromptConflictPath } from './prompt-conflict-index'
import { activePromptConflictCandidate } from './prompt-conflicts'
import type { PromptGitRunner } from './prompt-git-runner'
import { hasPendingPromptConflict } from './prompt-sync-operations'
import { scanPromptFiles, validatePromptVaultShape } from './prompt-vault-validation'

export async function readPromptDuplicateConflicts(
  dataDir: string,
  git: PromptGitRunner
): Promise<PromptDuplicateConflict[]> {
  if (!(await hasPendingPromptConflict(dataDir))) return []
  const candidate = await activePromptConflictCandidate(dataDir)
  await validatePromptVaultShape(candidate)
  const index = await git.run(candidate, ['ls-files', '--unmerged', '-z'])
  if (index.code !== 0) throw new Error('Unable to inspect prompt conflicts')
  if (index.stdout) return []
  const groups = new Map<string, { path: string; content: string }[]>()
  for (const file of await scanPromptFiles(candidate)) {
    validatePromptConflictPath(file.path)
    const current = groups.get(file.document.id) ?? []
    current.push({ path: file.path, content: file.content })
    groups.set(file.document.id, current)
  }
  const originalHead = await git.run(candidate, ['rev-parse', '--verify', 'ORIG_HEAD'])
  const localRef = originalHead.code === 0 ? 'ORIG_HEAD' : 'HEAD'
  const base = await git.run(candidate, ['merge-base', localRef, 'FETCH_HEAD'])
  const refs = [
    ...(base.code === 0 && /^[a-f0-9]{40,64}$/.test(base.stdout.trim())
      ? [{ source: 'base' as const, ref: base.stdout.trim() }]
      : []),
    { source: 'local' as const, ref: localRef },
    { source: 'remote' as const, ref: 'FETCH_HEAD' }
  ]
  const duplicates: PromptDuplicateConflict[] = []
  for (const [id, files] of groups) {
    if (files.length < 2) continue
    const versions: PromptDuplicateConflict['versions'] = []
    for (const file of files) {
      let found = false
      for (const ref of refs) {
        const result = await git.run(candidate, ['show', `${ref.ref}:${file.path}`])
        if (result.code !== 0 || result.stdout.includes('\0') || result.stdout.includes('\ufffd'))
          continue
        try {
          if (decodePrompt(result.stdout, file.path).prompt.id === id) {
            versions.push({ source: ref.source, path: file.path, content: result.stdout })
            found = true
          }
        } catch {
          continue
        }
      }
      if (!found) versions.push({ source: 'candidate', ...file })
    }
    duplicates.push({ id, paths: files.map((file) => file.path), versions })
  }
  return duplicates
}
