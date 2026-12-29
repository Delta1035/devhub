import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { ClientPromptStatus, PromptClient } from '@devhub/shared'

const content = z.string().nullable()
const activeSchema = z.object({ id: z.string(), original: content, applied: z.string() }).strict()
const stateSchema = z
  .object({
    active: activeSchema.nullable(),
    pending: z
      .object({ before: content, after: content, next: activeSchema.nullable() })
      .strict()
      .nullable()
  })
  .strict()
type State = z.infer<typeof stateSchema>

interface Deps {
  homeDir: string
  dataDir: string
}

export function createClientPromptManager({ homeDir, dataDir }: Deps): {
  list(): Promise<ClientPromptStatus[]>
  read(client: PromptClient): Promise<string>
  activate(client: PromptClient, id: string, text: string): Promise<void>
  deactivate(client: PromptClient): Promise<void>
  release(client: PromptClient): Promise<void>
} {
  const paths = {
    claude: join(homeDir, '.claude', 'CLAUDE.md'),
    codex: join(homeDir, '.codex', 'AGENTS.md')
  }
  let queue: Promise<unknown> = Promise.resolve()
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation, operation)
    queue = result.catch(() => undefined)
    return result
  }
  const statePath = (client: PromptClient): string => join(dataDir, `prompt-client-${client}.json`)

  async function load(client: PromptClient): Promise<State> {
    try {
      return stateSchema.parse(JSON.parse(await readFile(statePath(client), 'utf8')))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { active: null, pending: null }
      throw error
    }
  }

  async function save(client: PromptClient, state: State): Promise<void> {
    await mkdir(dataDir, { recursive: true })
    const destination = statePath(client)
    const temp = `${destination}.${randomUUID()}.tmp`
    try {
      await writeFile(temp, JSON.stringify(state), { mode: 0o600, flag: 'wx' })
      await rename(temp, destination)
    } finally {
      await unlink(temp).catch(() => undefined)
    }
  }

  async function current(client: PromptClient): Promise<string | null> {
    const file = paths[client]
    try {
      const info = await lstat(file)
      if (info.isSymbolicLink()) throw new Error('Client prompt is a symlink')
      if (!info.isFile() || info.size > 1024 * 1024) throw new Error('Invalid client prompt file')
      return (await readFile(file)).toString('base64')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  async function recover(
    client: PromptClient,
    state: State,
    actual: string | null
  ): Promise<State> {
    if (!state.pending) return state
    if (actual !== state.pending.before && actual !== state.pending.after) return state
    const next = actual === state.pending.after ? state.pending.next : state.active
    const recovered = { active: next, pending: null }
    await save(client, recovered)
    return recovered
  }

  async function replace(
    client: PromptClient,
    before: string | null,
    after: string | null
  ): Promise<void> {
    const file = paths[client]
    await mkdir(dirname(file), { recursive: true })
    if (after === null) {
      if ((await current(client)) !== before) throw new Error('Client prompt changed')
      await unlink(file)
      return
    }
    const temp = join(dirname(file), `.devhub-${randomUUID()}.tmp`)
    try {
      const mode = before === null ? 0o600 : (await lstat(file)).mode & 0o777
      await writeFile(temp, Buffer.from(after, 'base64'), { flag: 'wx', mode })
      if ((await current(client)) !== before) throw new Error('Client prompt changed')
      await rename(temp, file)
    } finally {
      await unlink(temp).catch(() => undefined)
    }
  }

  async function change(client: PromptClient, id: string | null, text?: string): Promise<void> {
    const before = await current(client)
    const state = await recover(client, await load(client), before)
    if (state.pending || (state.active && state.active.applied !== before))
      throw new Error('Client prompt changed')
    if (!id && !state.active) return
    const after =
      id === null ? state.active!.original : Buffer.from(text ?? '', 'utf8').toString('base64')
    const next =
      id === null
        ? null
        : { id, original: state.active ? state.active.original : before, applied: after! }
    await save(client, { ...state, pending: { before, after, next } })
    await replace(client, before, after)
    await save(client, { active: next, pending: null })
  }

  return {
    list: () =>
      serial(async () =>
        Promise.all(
          (['claude', 'codex'] as const).map(async (client) => {
            const actual = await current(client)
            const state = await recover(client, await load(client), actual)
            return {
              client,
              path: paths[client],
              activeId: state.active?.id ?? state.pending?.next?.id ?? null,
              status:
                state.pending || (state.active && state.active.applied !== actual)
                  ? 'changed'
                  : state.active
                    ? 'active'
                    : 'unmanaged',
              exists: actual !== null
            }
          })
        )
      ),
    read: (client) =>
      serial(async () => {
        const encoded = await current(client)
        if (encoded === null) throw new Error('Client prompt not found')
        return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(encoded, 'base64'))
      }),
    activate: (client, id, text) => serial(() => change(client, id, text)),
    deactivate: (client) => serial(() => change(client, null)),
    release: (client) =>
      serial(async () => {
        const actual = await current(client)
        const state = await recover(client, await load(client), actual)
        if (!state.pending && (!state.active || state.active.applied === actual))
          throw new Error('Client prompt is not changed')
        const archiveDir = join(dataDir, 'prompt-client-backups')
        await mkdir(archiveDir, { recursive: true, mode: 0o700 })
        await writeFile(join(archiveDir, `${client}-${randomUUID()}.json`), JSON.stringify(state), {
          mode: 0o600,
          flag: 'wx'
        })
        await save(client, { active: null, pending: null })
      })
  }
}
