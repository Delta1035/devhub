import { mkdir, readFile, rename, writeFile } from 'fs/promises'
import { dirname } from 'path'
import { z } from 'zod'
import {
  repositoryBindingSchema,
  repositoryConnectionSchema,
  repositorySchema,
  pipelineSchema,
  workItemSchema
} from '@devhub/shared'

const repositoryStateSchema = z.object({
  version: z.literal(1),
  connections: z.array(repositoryConnectionSchema),
  repositories: z.array(repositorySchema),
  bindings: z.array(repositoryBindingSchema),
  workItems: z.array(workItemSchema),
  pipelines: z.array(pipelineSchema)
})

export type RepositoryState = z.infer<typeof repositoryStateSchema>

export const emptyRepositoryState = (): RepositoryState => ({
  version: 1,
  connections: [],
  repositories: [],
  bindings: [],
  workItems: [],
  pipelines: []
})

export interface RepositoryStateStore {
  read(): Promise<RepositoryState>
  mutate<T>(fn: (state: RepositoryState) => Promise<T> | T): Promise<T>
}

export function createRepositoryStateStore(filePath: string): RepositoryStateStore {
  let cache: RepositoryState | null = null
  let queue: Promise<unknown> = Promise.resolve()

  const load = async (): Promise<RepositoryState> => {
    if (cache) return cache
    try {
      const raw = await readFile(filePath, 'utf8')
      const parsed = repositoryStateSchema.safeParse(JSON.parse(raw))
      cache = parsed.success ? parsed.data : emptyRepositoryState()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') cache = emptyRepositoryState()
      else cache = emptyRepositoryState()
    }
    return cache
  }

  const persist = async (state: RepositoryState): Promise<void> => {
    await mkdir(dirname(filePath), { recursive: true })
    const tempPath = `${filePath}.tmp`
    await writeFile(tempPath, JSON.stringify(state, null, 2) + '\n', 'utf8')
    await rename(tempPath, filePath)
  }

  return {
    read: load,
    mutate(fn) {
      const next = queue.then(async () => {
        const state = await load()
        const previous = structuredClone(state)
        try {
          const result = await fn(state)
          await persist(state)
          return result
        } catch (error) {
          cache = previous
          throw error
        }
      })
      queue = next.catch(() => undefined)
      return next
    }
  }
}
