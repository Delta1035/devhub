import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { scanPromptFiles, validatePromptVault } from './prompt-vault-validation'

async function optionalFile(path: string): Promise<Buffer | null> {
  try {
    const info = await lstat(path)
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('Invalid vault metadata')
    return await readFile(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function snapshotPromptVault(root: string): Promise<string> {
  await validatePromptVault(root)
  const files = (await scanPromptFiles(root))
    .map(({ path, content }) => [path, content])
    .sort(([a], [b]) => a!.localeCompare(b!))
  const manifest = await optionalFile(join(root, 'devhub-prompts.yaml'))
  const gitDir = join(root, '.git')
  const [head, index, packed] = await Promise.all([
    optionalFile(join(gitDir, 'HEAD')),
    optionalFile(join(gitDir, 'index')),
    optionalFile(join(gitDir, 'packed-refs'))
  ])
  let ref: Buffer | null = null
  if (head) {
    const value = head.toString('utf8').trim()
    if (value.startsWith('ref: ')) {
      const name = value.slice(5)
      if (
        !/^refs\/[A-Za-z0-9._/-]+$/.test(name) ||
        name.split('/').some((part) => !part || part === '.' || part === '..')
      ) {
        throw new Error('Invalid Git HEAD reference')
      }
      ref = await optionalFile(join(gitDir, ...name.split('/')))
    }
  }
  return JSON.stringify({
    files,
    manifest: manifest?.toString('base64') ?? null,
    head: head?.toString('base64') ?? null,
    index: index?.toString('base64') ?? null,
    packed: packed?.toString('base64') ?? null,
    ref: ref?.toString('base64') ?? null
  })
}
