import { randomUUID } from 'node:crypto'
import { cp, lstat, mkdir, readFile, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { containsLikelyPromptSecret, type PromptTransferInspection } from '@devhub/shared'
import { z } from 'zod'
import { validatePromptConflictPath } from './prompt-conflict-index'
import { createPromptTransaction } from './prompt-transaction'
import { snapshotPromptVault } from './prompt-vault-snapshot'
import { scanPromptFiles, validatePromptVault } from './prompt-vault-validation'

export interface PromptTransfer {
  inspect(directory: string): Promise<PromptTransferInspection>
  import(directory: string, allowLikelySecrets?: boolean): Promise<number>
  export(parent: string): Promise<string>
}

export function createPromptTransfer(
  dataDir: string,
  newId: () => string = randomUUID
): PromptTransfer {
  const root = join(dataDir, 'prompt-vault')

  async function directory(input: string): Promise<string> {
    const value = z.string().min(1).max(32768).parse(input)
    if (!isAbsolute(value)) throw new Error('An absolute directory is required')
    const info = await lstat(value)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Invalid directory')
    return realpath(value)
  }

  async function exists(path: string): Promise<boolean> {
    try {
      await lstat(path)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }

  async function sourceFiles(path: string): Promise<Awaited<ReturnType<typeof scanPromptFiles>>> {
    const manifest = await lstat(join(path, 'devhub-prompts.yaml'))
    if (!manifest.isFile() || manifest.isSymbolicLink()) throw new Error('Invalid vault manifest')
    await validatePromptVault(path)
    const files = await scanPromptFiles(path)
    for (const file of files) validatePromptConflictPath(file.path)
    return files
  }

  function likelySecrets(files: Awaited<ReturnType<typeof sourceFiles>>): boolean {
    return files.some(({ document }) =>
      containsLikelyPromptSecret(document.body, document.variables)
    )
  }

  function inside(parent: string, child: string): boolean {
    const path = relative(parent, child)
    return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path))
  }

  return {
    async inspect(input) {
      const source = await directory(input)
      const files = await sourceFiles(source)
      return { count: files.length, likelySecrets: likelySecrets(files) }
    },
    async import(input, allowLikelySecrets = false) {
      z.boolean().parse(allowLikelySecrets)
      const source = await directory(input)
      const incoming = await sourceFiles(source)
      if (!allowLikelySecrets && likelySecrets(incoming))
        throw new Error('Prompt import may contain a secret')
      await mkdir(dataDir, { recursive: true })
      const rootExists = await exists(root)
      if (rootExists) {
        await validatePromptVault(root)
        if (inside(await realpath(root), source) || inside(source, await realpath(root)))
          throw new Error('Import source overlaps the current vault')
      }
      const current = rootExists ? await scanPromptFiles(root) : []
      const originalSnapshot = rootExists ? await snapshotPromptVault(root) : null
      const ids = new Set(current.map((file) => file.document.id))
      const paths = new Set(current.map((file) => file.path.normalize('NFC').toLowerCase()))
      for (const file of incoming) {
        if (ids.has(file.document.id)) throw new Error('Duplicate prompt ID')
        if (paths.has(file.path.normalize('NFC').toLowerCase()))
          throw new Error('Prompt path already exists')
        ids.add(file.document.id)
        paths.add(file.path.normalize('NFC').toLowerCase())
      }
      const candidateName = `import-${randomUUID()}`
      const candidate = join(dataDir, `prompt-vault.${candidateName}`)
      if (rootExists)
        await cp(root, candidate, {
          recursive: true,
          errorOnExist: true,
          force: false,
          verbatimSymlinks: true
        })
      else {
        await mkdir(join(candidate, 'prompts'), { recursive: true })
        await writeFile(
          join(candidate, 'devhub-prompts.yaml'),
          await readFile(join(source, 'devhub-prompts.yaml')),
          { flag: 'wx' }
        )
      }
      for (const file of incoming) {
        const destination = join(candidate, ...file.path.split('/'))
        await mkdir(dirname(destination), { recursive: true })
        await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' })
      }
      await validatePromptVault(candidate)
      await createPromptTransaction(
        dataDir,
        validatePromptVault,
        rename,
        candidateName,
        async (backup) => {
          if (originalSnapshot === null || (await snapshotPromptVault(backup)) !== originalSnapshot)
            throw new Error('The local vault changed during import')
        }
      ).publish()
      return incoming.length
    },
    async export(input) {
      const parent = await directory(input)
      const rootExists = await exists(root)
      if (rootExists) {
        await validatePromptVault(root)
        if (inside(await realpath(root), parent))
          throw new Error('Export destination overlaps the current vault')
      }
      const files = rootExists ? await scanPromptFiles(root) : []
      const id = newId()
      const destination = join(parent, `devhub-prompts-${id}`)
      const marker = join(parent, `.devhub-export-${id}.incomplete`)
      await mkdir(destination)
      try {
        await writeFile(marker, 'Incomplete export\n', { flag: 'wx' })
        await mkdir(join(destination, 'prompts'))
        const manifest =
          rootExists && (await exists(join(root, 'devhub-prompts.yaml')))
            ? await readFile(join(root, 'devhub-prompts.yaml'))
            : 'schemaVersion: 1\n'
        await writeFile(join(destination, 'devhub-prompts.yaml'), manifest, { flag: 'wx' })
        for (const file of files) {
          validatePromptConflictPath(file.path)
          const output = join(destination, ...file.path.split('/'))
          await mkdir(dirname(output), { recursive: true })
          await writeFile(output, file.content, { encoding: 'utf8', flag: 'wx' })
        }
        await validatePromptVault(destination)
        await unlink(marker)
        return destination
      } catch (error) {
        throw new Error(`Export incomplete at ${destination}`, { cause: error })
      }
    }
  }
}
