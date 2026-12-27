import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, open, readFile, rename, rm, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

const journalSchema = z
  .object({
    version: z.literal(1),
    hadRoot: z.boolean(),
    candidate: z
      .string()
      .regex(/^(?:next|resolution|import|import-[0-9a-f-]{36})$/)
      .default('next')
  })
  .strict()

export interface PromptTransaction {
  publish(): Promise<void>
  recover(): Promise<void>
}

export function createPromptTransaction(
  dataDir: string,
  validate: (path: string) => Promise<void>,
  move: typeof rename = rename,
  candidate: string = 'next',
  verifyOriginal?: (path: string) => Promise<void>
): PromptTransaction {
  const root = join(dataDir, 'prompt-vault')
  const candidatePath = (name: string): string => {
    const safe = z
      .string()
      .regex(/^(?:next|resolution|import|import-[0-9a-f-]{36})$/)
      .parse(name)
    return join(dataDir, `prompt-vault.${safe}`)
  }
  const backup = join(dataDir, 'prompt-vault.previous')
  const journal = join(dataDir, 'prompt-vault-transaction.json')

  async function directoryExists(path: string): Promise<boolean> {
    try {
      const info = await lstat(path)
      if (!info.isDirectory() || info.isSymbolicLink())
        throw new Error(`Invalid directory: ${path}`)
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }

  async function recover(): Promise<void> {
    let record: z.infer<typeof journalSchema>
    try {
      const info = await lstat(journal)
      if (!info.isFile() || info.isSymbolicLink()) throw new Error('Invalid transaction journal')
      record = journalSchema.parse(JSON.parse(await readFile(journal, 'utf8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        if (await directoryExists(backup))
          throw new Error('Untracked prompt backup exists', { cause: error })
        return
      }
      throw error
    }
    const stage = candidatePath(record.candidate)
    const [hasRoot, hasStage, hasBackup] = await Promise.all([
      directoryExists(root),
      directoryExists(stage),
      directoryExists(backup)
    ])
    if (hasRoot && hasBackup && !hasStage && record.hadRoot) {
      try {
        await validate(root)
      } catch (error) {
        await move(root, stage)
        await move(backup, root)
        await unlink(journal)
        throw new Error('Invalid prompt candidate was rolled back', { cause: error })
      }
      await rm(backup, { recursive: true })
    } else if (!hasRoot && hasBackup && record.hadRoot) {
      await move(backup, root)
    } else if (hasRoot && !hasBackup && !hasStage) {
      await validate(root)
    } else if (hasBackup || (record.hadRoot && !hasRoot) || (!hasRoot && !hasStage)) {
      throw new Error('Ambiguous prompt transaction; both copies have been preserved')
    }
    await unlink(journal)
  }

  async function publish(): Promise<void> {
    const stage = candidatePath(candidate)
    await mkdir(dataDir, { recursive: true })
    if (await directoryExists(backup)) throw new Error('Prompt backup already exists')
    if (!(await directoryExists(stage))) throw new Error('Prompt candidate is missing')
    await validate(stage)
    const hadRoot = await directoryExists(root)
    const temporary = join(dataDir, `.prompt-transaction-${randomUUID()}.tmp`)
    try {
      const file = await open(temporary, 'wx')
      try {
        await file.writeFile(JSON.stringify({ version: 1, hadRoot, candidate }))
        await file.sync()
      } finally {
        await file.close()
      }
      await link(temporary, journal)
    } finally {
      await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
    if (hadRoot) {
      await move(root, backup)
      try {
        await verifyOriginal?.(backup)
      } catch (error) {
        await move(backup, root)
        await unlink(journal)
        throw error
      }
    }
    await move(stage, root)
    await recover()
  }

  return { publish, recover }
}
