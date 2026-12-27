import { DevhubError, promptDocumentSchema, type PromptDocument } from '@devhub/shared'
import { parseDocument, stringify } from 'yaml'

export interface DecodedPrompt {
  prompt: PromptDocument
  metadata: Record<string, unknown>
}

export class PromptDocumentError extends DevhubError {
  constructor(message: string) {
    super('INVALID_INPUT', message)
  }
}

export function decodePromptUtf8(data: Uint8Array, path: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    throw new PromptDocumentError(`${path}: invalid UTF-8`)
  }
}

export function decodePrompt(raw: string, path: string): DecodedPrompt {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw)
  if (!match) throw new PromptDocumentError(`${path}: invalid front matter`)
  const parsed = parseMetadata(match[1]!)
  if (!parsed.ok) throw new PromptDocumentError(`${path}: invalid YAML front matter`)
  const metadata = parsed.value
  if (
    !isSafeValue(metadata) ||
    !metadata ||
    Array.isArray(metadata) ||
    typeof metadata !== 'object' ||
    'body' in metadata
  ) {
    throw new PromptDocumentError(`${path}: invalid front matter values`)
  }
  const result = promptDocumentSchema.safeParse({ ...metadata, body: raw.slice(match[0].length) })
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join('.') || 'document').join(', ')
    throw new PromptDocumentError(`${path}: invalid prompt fields: ${fields}`)
  }
  return { prompt: result.data, metadata: Object.fromEntries(Object.entries(metadata)) }
}

function parseMetadata(input: string): { ok: true; value: unknown } | { ok: false } {
  try {
    const document = parseDocument(input, { uniqueKeys: true })
    if (document.errors.length) return { ok: false }
    return { ok: true, value: document.toJS({ maxAliasCount: 0 }) }
  } catch {
    return { ok: false }
  }
}

export function encodePrompt(
  prompt: PromptDocument,
  metadata: Record<string, unknown> = {}
): string {
  const valid = promptDocumentSchema.parse(prompt)
  const { body, ...fields } = valid
  const priorScope = metadata.scope
  const scopeExtras =
    priorScope && typeof priorScope === 'object' && !Array.isArray(priorScope)
      ? Object.fromEntries(
          Object.entries(priorScope).filter(([key]) => !['kind', 'repositoryKey'].includes(key))
        )
      : {}
  const scope = { ...scopeExtras, ...fields.scope }
  const previousVariables = Array.isArray(metadata.variables) ? metadata.variables : []
  const variables = fields.variables.map((variable) => {
    const previous: unknown = previousVariables.find(
      (item: unknown) =>
        item !== null && typeof item === 'object' && 'name' in item && item.name === variable.name
    )
    const extras =
      previous && typeof previous === 'object'
        ? Object.fromEntries(
            Object.entries(previous).filter(
              ([key]) => !['name', 'label', 'description', 'required', 'default'].includes(key)
            )
          )
        : {}
    return { ...extras, ...variable }
  })
  const known = [
    'schemaVersion',
    'id',
    'title',
    'description',
    'type',
    'tags',
    'scope',
    'variables',
    'favorite',
    'createdAt',
    'updatedAt'
  ]
  const extras = Object.fromEntries(
    Object.entries(metadata).filter(([key]) => !known.includes(key))
  )
  const frontMatter = { ...extras, ...fields, scope, variables }
  if (!isSafeValue(frontMatter)) throw new Error('Invalid front matter values')
  return `---\n${stringify(frontMatter)}---\n${body}`
}

function isSafeValue(value: unknown, depth = 0): boolean {
  if (depth > 30) return false
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => isSafeValue(item, depth + 1))
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false
  return Object.entries(value).every(
    ([key, item]) => key !== '__proto__' && isSafeValue(item, depth + 1)
  )
}
