import { z } from 'zod'
import {
  normalizeRepositoryKey,
  promptDocumentSchema,
  promptQuerySchema,
  type PromptDocument,
  type PromptQuery,
  type PromptView,
  type RepositoryView
} from '@devhub/shared'
import type { JsonStore } from '../storage/json-store'
import type { PromptStore } from './prompt-store'

export const promptLocalStateSchema = z.record(z.uuid(), z.iso.datetime())

export interface PromptService {
  list(query?: PromptQuery): Promise<PromptView[]>
  save(input: PromptDocument, expected?: PromptDocument | null): Promise<PromptDocument>
  delete(id: string, expected?: PromptDocument): Promise<void>
  recordUse(id: string): Promise<void>
  exclusive<T>(operation: () => Promise<T>): Promise<T>
}

interface PromptServiceDeps {
  store: PromptStore
  local: JsonStore<Record<string, string>>
  repositories: () => Promise<RepositoryView[]>
  emit: () => void
  onContentChange?: () => void
  now?: () => Date
  beforeAccess?: () => Promise<void>
  beforeWrite?: () => Promise<void>
}

export function createPromptService({
  store,
  local,
  repositories,
  emit,
  onContentChange = () => undefined,
  now = () => new Date(),
  beforeAccess = async () => undefined,
  beforeWrite = async () => undefined
}: PromptServiceDeps): PromptService {
  let pending: Promise<unknown> = Promise.resolve()
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      await beforeAccess()
      return operation()
    }
    const result = pending.then(run, run)
    pending = result.catch(() => undefined)
    return result
  }
  const parseId = (id: string): string => z.uuid().parse(id)

  return {
    exclusive: serial,
    list: (query) =>
      serial(async () => {
        const filter = promptQuerySchema.parse(query ?? {})
        const [documents, used, repos] = await Promise.all([
          store.list(),
          local.read(),
          repositories()
        ])
        return documents
          .filter((document) => matches(document, filter))
          .map((document) => {
            const key = document.scope.kind === 'repository' ? document.scope.repositoryKey : null
            const projects = key
              ? repos.flatMap((repository) => {
                  if (!repository.binding || !repository.project) return []
                  try {
                    return normalizeRepositoryKey(repository.url) === key
                      ? [repository.project]
                      : []
                  } catch {
                    return []
                  }
                })
              : []
            return { document, lastUsedAt: used[document.id], projects }
          })
      }),
    save: (input, expected) =>
      serial(async () => {
        await beforeWrite()
        const prompt = promptDocumentSchema.parse(input)
        if (expected !== undefined) {
          const reference = z.union([promptDocumentSchema, z.null()]).parse(expected)
          const current = (await store.list()).find((item) => item.id === prompt.id)
          if (
            reference === null
              ? Boolean(current)
              : !current ||
                reference.id !== prompt.id ||
                JSON.stringify(current) !== JSON.stringify(reference)
          ) {
            throw new Error('Prompt changed since editing began')
          }
        }
        await store.save(prompt)
        onContentChange()
        emit()
        return prompt
      }),
    delete: (id, expected) =>
      serial(async () => {
        await beforeWrite()
        const parsed = parseId(id)
        if (expected !== undefined) {
          const reference = promptDocumentSchema.parse(expected)
          const current = (await store.list()).find((item) => item.id === parsed)
          if (
            !current ||
            reference.id !== parsed ||
            JSON.stringify(current) !== JSON.stringify(reference)
          ) {
            throw new Error('Prompt changed since editing began')
          }
        }
        await store.delete(parsed)
        const state = await local.read()
        if (parsed in state) {
          const next = { ...state }
          delete next[parsed]
          await local.write(next)
        }
        onContentChange()
        emit()
      }),
    recordUse: (id) =>
      serial(async () => {
        const parsed = parseId(id)
        if (!(await store.list()).some((prompt) => prompt.id === parsed))
          throw new Error('Prompt not found')
        const state = await local.read()
        await local.write({ ...state, [parsed]: now().toISOString() })
        emit()
      })
  }
}

function matches(prompt: PromptDocument, query: PromptQuery): boolean {
  const search = query.search?.trim().toLowerCase()
  return (
    (!search ||
      [prompt.title, prompt.description ?? '', prompt.body, ...prompt.tags].some((text) =>
        text.toLowerCase().includes(search)
      )) &&
    (!query.type || prompt.type === query.type) &&
    (!query.repositoryKey ||
      (prompt.scope.kind === 'repository' && prompt.scope.repositoryKey === query.repositoryKey)) &&
    (!query.tag || prompt.tags.some((tag) => tag.toLowerCase() === query.tag!.toLowerCase())) &&
    (query.favorite === undefined || prompt.favorite === query.favorite)
  )
}
