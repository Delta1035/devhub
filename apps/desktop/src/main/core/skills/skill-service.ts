import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import {
  skillClientSchema,
  skillNameSchema,
  skillRepositorySchema,
  type SkillBackup,
  type SkillClient,
  type SkillImportResult,
  type SkillRepository,
  type SkillView
} from '@devhub/shared'
import type { PromptGitRunner } from '../prompts/prompt-git-runner'
import { copySkill, hashSkill } from './skill-files'
import { inspectClientSkill, sameLink } from './skill-client-file'
import { fetchSkill } from './skill-repository'
import { createSkillStore, type SkillEntry } from './skill-store'

async function directory(path: string, create: boolean): Promise<boolean> {
  try {
    const info = await lstat(path)
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('SKILL_UNSAFE')
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    if (!create) return false
    await mkdir(path)
    return true
  }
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

interface SkillService {
  list(): Promise<SkillView[]>
  import(client: SkillClient): Promise<SkillImportResult>
  install(name: string, source: SkillRepository): Promise<void>
  toggle(name: string, client: SkillClient, enabled: boolean): Promise<void>
  release(name: string, client: SkillClient): Promise<void>
  update(name: string): Promise<string>
  uninstall(name: string): Promise<string>
  listBackups(): Promise<SkillBackup[]>
  restoreBackup(id: string): Promise<void>
}

export function createSkillService(
  dataDir: string,
  home: string,
  git: PromptGitRunner
): SkillService {
  const store = createSkillStore(dataDir)
  const content = join(dataDir, 'skill-content')
  let queue: Promise<unknown> = Promise.resolve()
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation, operation)
    queue = result.catch(() => undefined)
    return result
  }
  async function clientRoot(client: SkillClient, create: boolean): Promise<string | null> {
    const base = join(home, client === 'claude' ? '.claude' : '.codex')
    if (!(await directory(base, create))) return null
    const root = join(base, 'skills')
    return (await directory(root, create)) ? root : null
  }
  function find(entries: SkillEntry[], name: string): SkillEntry {
    const entry = entries.find((item) => item.name.toLowerCase() === name.toLowerCase())
    if (!entry) throw new Error('SKILL_NOT_FOUND')
    return entry
  }
  async function ensureContent(): Promise<void> {
    await mkdir(content, { recursive: true })
  }
  async function backup(entry: SkillEntry, reason: 'update' | 'uninstall'): Promise<void> {
    const backups = await store.loadBackups()
    backups.push({
      id: randomUUID(),
      name: entry.name,
      folder: entry.folder,
      hash: entry.hash,
      source: entry.source,
      createdAt: new Date().toISOString(),
      reason
    })
    await store.saveBackups(backups)
  }
  function unlocked(entry: SkillEntry): void {
    if (entry.pending) throw new Error('SKILL_PENDING')
    if (entry.bindings.claude || entry.bindings.codex) throw new Error('SKILL_DISABLE_FIRST')
  }
  return {
    list: (): Promise<SkillView[]> =>
      serial(async () =>
        (await store.load()).map((entry) => ({
          name: entry.name,
          source: entry.source,
          enabled: { claude: entry.bindings.claude !== null, codex: entry.bindings.codex !== null },
          attention: entry.pending?.client ?? null
        }))
      ),
    import: (input: SkillClient): Promise<SkillImportResult> =>
      serial(async () => {
        const client = skillClientSchema.parse(input)
        const root = await clientRoot(client, false)
        if (!root) return { imported: 0, skipped: 0 }
        const entries = await store.load()
        let imported = 0
        let skipped = 0
        await ensureContent()
        for (const name of (await readdir(root)).sort()) {
          if (!skillNameSchema.safeParse(name).success) continue
          const entry = entries.find((item) => item.name.toLowerCase() === name.toLowerCase())
          if (entry?.bindings[client] || entry?.pending) {
            skipped++
            continue
          }
          const source = join(root, name)
          let snapshot: Awaited<ReturnType<typeof inspectClientSkill>>
          try {
            snapshot = await inspectClientSkill(source)
          } catch {
            skipped++
            continue
          }
          if (entry) {
            if (entry.name !== name || entry.hash !== snapshot.hash) {
              skipped++
              continue
            }
            entry.bindings[client] = snapshot.hash
            entry.links[client] = snapshot.link
          } else {
            const folder = randomUUID()
            const dest = join(content, folder)
            try {
              if ((await copySkill(snapshot.source, dest)) !== snapshot.hash)
                throw new Error('SKILL_CHANGED')
              const after = await inspectClientSkill(source)
              if (after.hash !== snapshot.hash || !sameLink(after.link, snapshot.link))
                throw new Error('SKILL_CHANGED')
            } catch {
              skipped++
              continue
            }
            const bindings = { claude: null, codex: null } as SkillEntry['bindings']
            bindings[client] = snapshot.hash
            const links = { claude: null, codex: null } as SkillEntry['links']
            links[client] = snapshot.link
            entries.push({
              name,
              folder,
              hash: snapshot.hash,
              source: null,
              bindings,
              links,
              pending: null
            })
          }
          await store.save(entries)
          imported++
        }
        return { imported, skipped }
      }),
    install: (inputName: string, inputSource: SkillRepository): Promise<void> =>
      serial(async () => {
        const name = skillNameSchema.parse(inputName)
        const source = skillRepositorySchema.parse(inputSource)
        const entries = await store.load()
        if (entries.some((entry) => entry.name.toLowerCase() === name.toLowerCase()))
          throw new Error('SKILL_CONFLICT')
        await ensureContent()
        const folder = randomUUID()
        const hash = await fetchSkill(dataDir, source, join(content, folder), git)
        entries.push({
          name,
          folder,
          hash,
          source,
          bindings: { claude: null, codex: null },
          links: { claude: null, codex: null },
          pending: null
        })
        await store.save(entries)
      }),
    toggle: (inputName: string, inputClient: SkillClient, inputEnabled: boolean): Promise<void> =>
      serial(async () => {
        const name = skillNameSchema.parse(inputName)
        const client = skillClientSchema.parse(inputClient)
        const enabled = z.boolean().parse(inputEnabled)
        const entries = await store.load()
        const entry = find(entries, name)
        if (entry.pending) throw new Error('SKILL_PENDING')
        if (Boolean(entry.bindings[client]) === enabled) return
        const root = await clientRoot(client, enabled)
        if (!root) throw new Error('SKILL_CHANGED')
        const target = join(root, entry.name)
        if (enabled) {
          if (
            (await readdir(root)).some((item) => item.toLowerCase() === entry.name.toLowerCase()) ||
            (await exists(target))
          )
            throw new Error('SKILL_CONFLICT')
          if ((await hashSkill(join(content, entry.folder))) !== entry.hash)
            throw new Error('SKILL_CHANGED')
        } else {
          const current = await inspectClientSkill(target)
          if (
            current.hash !== entry.bindings[client] ||
            !sameLink(current.link, entry.links[client])
          )
            throw new Error('SKILL_CHANGED')
        }
        entry.pending = { client, enabled }
        await store.save(entries)
        if (enabled) {
          if ((await copySkill(join(content, entry.folder), target)) !== entry.hash)
            throw new Error('SKILL_CHANGED')
          entry.bindings[client] = entry.hash
          entry.links[client] = null
        } else {
          const backups = join(dirname(root), '.devhub-skill-backups')
          await directory(backups, true)
          await rename(target, join(backups, `${entry.name}-${randomUUID()}`))
          entry.bindings[client] = null
          entry.links[client] = null
        }
        entry.pending = null
        await store.save(entries)
      }),
    release: (inputName: string, inputClient: SkillClient): Promise<void> =>
      serial(async () => {
        const name = skillNameSchema.parse(inputName)
        const client = skillClientSchema.parse(inputClient)
        const entries = await store.load()
        const entry = find(entries, name)
        if (entry.pending && entry.pending.client !== client) throw new Error('SKILL_PENDING')
        entry.bindings[client] = null
        entry.links[client] = null
        entry.pending = null
        await store.save(entries)
      }),
    update: (inputName: string): Promise<string> =>
      serial(async () => {
        const entries = await store.load()
        const entry = find(entries, skillNameSchema.parse(inputName))
        unlocked(entry)
        if (!entry.source) throw new Error('SKILL_NO_SOURCE')
        if ((await hashSkill(join(content, entry.folder))) !== entry.hash)
          throw new Error('SKILL_CHANGED')
        const previous = join(content, entry.folder)
        const folder = randomUUID()
        const hash = await fetchSkill(dataDir, entry.source, join(content, folder), git)
        if ((await hashSkill(previous)) !== entry.hash) throw new Error('SKILL_CHANGED')
        await backup(entry, 'update')
        entry.folder = folder
        entry.hash = hash
        await store.save(entries)
        return previous
      }),
    listBackups: (): Promise<SkillBackup[]> =>
      serial(async () =>
        (await store.loadBackups())
          .map(({ id, name, createdAt, reason }) => ({ id, name, createdAt, reason }))
          .reverse()
      ),
    restoreBackup: (inputId: string): Promise<void> =>
      serial(async () => {
        const id = z.uuid().parse(inputId)
        const entries = await store.load()
        const saved = (await store.loadBackups()).find((item) => item.id === id)
        if (!saved) throw new Error('SKILL_NOT_FOUND')
        if (entries.some((entry) => entry.name.toLowerCase() === saved.name.toLowerCase()))
          throw new Error('SKILL_CONFLICT')
        if ((await hashSkill(join(content, saved.folder))) !== saved.hash)
          throw new Error('SKILL_CHANGED')
        const folder = randomUUID()
        if ((await copySkill(join(content, saved.folder), join(content, folder))) !== saved.hash)
          throw new Error('SKILL_CHANGED')
        entries.push({
          name: saved.name,
          folder,
          hash: saved.hash,
          source: saved.source,
          bindings: { claude: null, codex: null },
          links: { claude: null, codex: null },
          pending: null
        })
        await store.save(entries)
      }),
    uninstall: (inputName: string): Promise<string> =>
      serial(async () => {
        const entries = await store.load()
        const entry = find(entries, skillNameSchema.parse(inputName))
        unlocked(entry)
        if ((await hashSkill(join(content, entry.folder))) !== entry.hash)
          throw new Error('SKILL_CHANGED')
        await backup(entry, 'uninstall')
        await store.save(entries.filter((item) => item !== entry))
        return join(content, entry.folder)
      })
  }
}
