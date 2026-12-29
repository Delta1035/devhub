import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { skillClientSchema, skillNameSchema, skillRepositorySchema } from '@devhub/shared'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const linkSchema = z
  .object({ target: z.string().max(32768), resolved: z.string().max(32768) })
  .strict()
const entrySchema = z
  .object({
    name: skillNameSchema,
    folder: z.uuid(),
    hash: digest,
    source: skillRepositorySchema.nullable(),
    bindings: z.object({ claude: digest.nullable(), codex: digest.nullable() }).strict(),
    links: z
      .object({ claude: linkSchema.nullable(), codex: linkSchema.nullable() })
      .strict()
      .default(() => ({ claude: null, codex: null })),
    pending: z.object({ client: skillClientSchema, enabled: z.boolean() }).strict().nullable()
  })
  .strict()
const entriesSchema = z
  .array(entrySchema)
  .max(1000)
  .refine(
    (entries) => new Set(entries.map((entry) => entry.name.toLowerCase())).size === entries.length
  )
const backupSchema = z
  .object({
    id: z.uuid(),
    name: skillNameSchema,
    folder: z.uuid(),
    hash: digest,
    source: skillRepositorySchema.nullable(),
    createdAt: z.iso.datetime(),
    reason: z.enum(['update', 'uninstall'])
  })
  .strict()
const backupsSchema = z.array(backupSchema).max(10000)
export type SkillEntry = z.infer<typeof entrySchema>
export type StoredSkillBackup = z.infer<typeof backupSchema>
interface SkillStore {
  load(): Promise<SkillEntry[]>
  save(entries: SkillEntry[]): Promise<void>
  loadBackups(): Promise<StoredSkillBackup[]>
  saveBackups(backups: StoredSkillBackup[]): Promise<void>
}

export function createSkillStore(dataDir: string): SkillStore {
  async function load<T>(name: string, schema: z.ZodType<T>, empty: T): Promise<T> {
    try {
      return schema.parse(JSON.parse(await readFile(join(dataDir, name), 'utf8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty
      throw error
    }
  }
  async function save<T>(name: string, schema: z.ZodType<T>, value: T): Promise<void> {
    await mkdir(dataDir, { recursive: true })
    const file = join(dataDir, name)
    const temporary = `${file}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, JSON.stringify(schema.parse(value), null, 2), {
        flag: 'wx',
        mode: 0o600
      })
      await rename(temporary, file)
    } finally {
      await unlink(temporary).catch(() => undefined)
    }
  }
  return {
    load: () => load('skills.json', entriesSchema, []),
    save: (entries: SkillEntry[]) => save('skills.json', entriesSchema, entries),
    loadBackups: () => load('skill-backups.json', backupsSchema, []),
    saveBackups: (backups: StoredSkillBackup[]) =>
      save('skill-backups.json', backupsSchema, backups)
  }
}
