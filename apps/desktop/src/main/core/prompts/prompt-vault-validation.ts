import { lstat, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { PromptDocument } from '@devhub/shared'
import { decodePrompt, decodePromptUtf8 } from './prompt-codec'
import { createPromptStore } from './prompt-store'

export async function validatePromptVaultShape(path: string): Promise<void> {
  const rootInfo = await lstat(path)
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink())
    throw new Error('Invalid vault directory')
  async function walk(directory: string, metadata: boolean): Promise<void> {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const child = join(directory, entry.name)
      if (entry.isSymbolicLink()) throw new Error('Vault contains a symbolic link')
      if (directory === path && !['.git', 'prompts', 'devhub-prompts.yaml'].includes(entry.name)) {
        throw new Error('Unexpected vault file')
      }
      const insideMetadata = metadata || (directory === path && entry.name === '.git')
      if (entry.isDirectory()) await walk(child, insideMetadata)
      else if (!entry.isFile()) throw new Error('Unsupported vault file')
      else if (!insideMetadata && directory !== path && !entry.name.toLowerCase().endsWith('.md')) {
        throw new Error('Unexpected prompt file')
      }
    }
  }
  await walk(path, false)
}

export async function validatePromptVault(path: string): Promise<void> {
  await validatePromptVaultShape(path)
  await createPromptStore(path).list()
}

export async function scanPromptFiles(
  root: string
): Promise<{ path: string; content: string; document: PromptDocument }[]> {
  const files: { path: string; content: string; document: PromptDocument }[] = []
  async function walk(directory: string, parts: string[]): Promise<void> {
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    for (const entry of entries) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) await walk(path, [...parts, entry.name])
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        const relative = ['prompts', ...parts, entry.name].join('/')
        const content = decodePromptUtf8(await readFile(path), path)
        files.push({ path: relative, content, document: decodePrompt(content, relative).prompt })
      }
    }
  }
  await walk(join(root, 'prompts'), [])
  return files
}
