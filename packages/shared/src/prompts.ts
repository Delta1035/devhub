import { z } from 'zod'

const variableName = /^[A-Za-z_][A-Za-z0-9_]*$/

export const promptVariableSchema = z.object({
  name: z.string().regex(variableName),
  label: z.string().optional(),
  description: z.string().optional(),
  required: z.boolean(),
  default: z.string().optional()
})
export type PromptVariable = z.infer<typeof promptVariableSchema>

export const promptDocumentSchema = z
  .object({
    schemaVersion: z.literal(1),
    id: z.uuid(),
    title: z.string().trim().min(1),
    description: z.string().optional(),
    type: z.string().trim().min(1),
    tags: z.array(z.string().trim().min(1)).transform((tags) => {
      const seen = new Set<string>()
      return tags.filter((tag) => {
        const key = tag.normalize('NFKC').toUpperCase().toLowerCase()
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    }),
    scope: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('global') }),
      z.object({ kind: z.literal('repository'), repositoryKey: z.string().min(1) })
    ]),
    variables: z.array(promptVariableSchema),
    favorite: z.boolean(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    body: z.string()
  })
  .superRefine((value, ctx) => {
    const names = new Set<string>()
    value.variables.forEach((variable, index) => {
      if (names.has(variable.name)) {
        ctx.addIssue({
          code: 'custom',
          path: ['variables', index, 'name'],
          message: 'Duplicate variable'
        })
      }
      names.add(variable.name)
    })
    if (value.scope.kind === 'repository') {
      try {
        if (normalizeRepositoryKey(value.scope.repositoryKey) !== value.scope.repositoryKey)
          throw new Error()
      } catch {
        ctx.addIssue({
          code: 'custom',
          path: ['scope', 'repositoryKey'],
          message: 'Invalid repository key'
        })
      }
    }
  })
export type PromptDocument = z.infer<typeof promptDocumentSchema>

export const promptQuerySchema = z
  .object({
    search: z.string().max(500).optional(),
    type: z.string().max(200).optional(),
    repositoryKey: z.string().max(1000).optional(),
    tag: z.string().max(200).optional(),
    favorite: z.boolean().optional()
  })
  .strict()
export type PromptQuery = z.infer<typeof promptQuerySchema>
export type PromptView = {
  document: PromptDocument
  lastUsedAt?: string
  projects: { id: string; name: string; path: string }[]
}

export type PromptClient = 'claude' | 'codex'
export interface ClientPromptStatus {
  client: PromptClient
  path: string
  activeId: string | null
  status: 'unmanaged' | 'active' | 'changed'
  exists: boolean
}

export interface PromptSyncConfiguration {
  remoteUrl: string
  branch: string
  auth: 'https' | 'ssh'
  credentialConfigured: boolean
}

export interface PromptSyncConfigurationInput {
  remoteUrl: string
  branch: string
  auth: 'https' | 'ssh'
  token?: string
  replaceExisting?: boolean
}

export type PromptSyncState =
  | { status: 'unconfigured' }
  | { status: 'local-changes' | 'syncing' | 'synced' | 'conflict'; config: PromptSyncConfiguration }
  | { status: 'error'; config: PromptSyncConfiguration; phase: string }

export interface PromptFileConflict {
  path: string
  base: string | null
  local: string | null
  remote: string | null
}

export interface PromptConflictDecision {
  path: string
  choice: 'local' | 'remote' | 'manual'
  content?: string | null
}

export interface PromptDuplicateConflict {
  id: string
  paths: string[]
  versions: { source: 'base' | 'local' | 'remote' | 'candidate'; path: string; content: string }[]
}

export interface PromptDuplicateDecision {
  id: string
  choice: 'local' | 'remote' | 'manual'
  path?: string
  content?: string | null
}

export interface PromptConflictSet {
  files: PromptFileConflict[]
  duplicates: PromptDuplicateConflict[]
}

export interface PromptConflictResolutionInput {
  decisions: PromptConflictDecision[]
  duplicateDecisions: PromptDuplicateDecision[]
  allowLikelySecrets?: boolean
}

export interface PromptTransferInspection {
  count: number
  likelySecrets: boolean
}

export function containsLikelyPromptSecret(body: string, variables: PromptVariable[]): boolean {
  const content = [body, ...variables.map((variable) => variable.default ?? '')].join('\n')
  return /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:ghp|github_pat|sk)_[A-Za-z0-9_]{16,}|\b(?:password|passwd|api[_-]?key|token|secret)\s*[:=]\s*["']?[^\s"']{8,}/i.test(
    content
  )
}

export function renderPromptTemplate(
  body: string,
  variables: PromptVariable[],
  values: Record<string, string>
): string {
  const declared = new Map<string, PromptVariable>()
  for (const variable of variables) {
    if (!variableName.test(variable.name) || declared.has(variable.name)) {
      throw new Error(`Invalid or duplicate variable: ${variable.name}`)
    }
    declared.set(variable.name, variable)
  }
  const tokens: { start: number; end: number; name: string }[] = []
  for (let position = 0; position < body.length;) {
    const start = body.indexOf('{{', position)
    const stray = body.indexOf('}}', position)
    if (start < 0 && stray < 0) break
    const at = start < 0 || (stray >= 0 && stray < start) ? stray : start
    const line = body.slice(0, at).split('\n')
    const location = `${line.length}:${line[line.length - 1]!.length + 1}`
    if (at !== start) throw new Error(`Invalid template at ${location}`)
    const end = body.indexOf('}}', start + 2)
    if (end < 0) throw new Error(`Invalid template at ${location}`)
    const name = body.slice(start + 2, end)
    if (!variableName.test(name)) throw new Error(`Invalid template at ${location}`)
    if (!declared.has(name)) throw new Error(`Unknown variable ${name} at ${location}`)
    tokens.push({ start, end: end + 2, name })
    position = end + 2
  }
  for (const variable of variables) {
    if (variable.required && !(values[variable.name] ?? variable.default ?? '')) {
      throw new Error(`Required variable missing: ${variable.name}`)
    }
  }
  let result = ''
  let position = 0
  for (const token of tokens) {
    result +=
      body.slice(position, token.start) +
      (values[token.name] ?? declared.get(token.name)?.default ?? '')
    position = token.end
  }
  return result + body.slice(position)
}

export function normalizeRepositoryKey(input: string): string {
  const trimmed = input.trim()
  const scp = /^git@([^/:]+):(.+)$/.exec(trimmed)
  const canonicalKey = !scp && /^[^:/]+(?::\d+)?\//.test(trimmed)
  const address = scp
    ? `ssh://git@${scp[1]}/${scp[2]}`
    : canonicalKey
      ? `https://${trimmed}`
      : trimmed
  if (/[?#\\]/.test(address) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(address) || /%/i.test(address)) {
    throw new Error('Invalid repository address')
  }
  const parts = /^(https?|ssh):\/\/(?:(git)@)?([A-Za-z0-9.-]+)(?::(\d+))?\/(.+)$/.exec(address)
  if (!parts || (parts[2] && parts[1] !== 'ssh')) throw new Error('Invalid repository address')
  const segments = parts[5]!.split('/').filter(Boolean)
  if (segments.length < 2 || segments.some((segment) => !/^[A-Za-z0-9._~-]+$/.test(segment))) {
    throw new Error('Invalid repository address')
  }
  segments[segments.length - 1] = segments[segments.length - 1]!.replace(/\.git$/i, '')
  if (!segments[segments.length - 1]) throw new Error('Invalid repository address')
  const host = parts[3]!.toLowerCase()
  const defaultPort =
    !canonicalKey &&
    ((parts[1] === 'https' && parts[4] === '443') ||
      (parts[1] === 'http' && parts[4] === '80') ||
      (parts[1] === 'ssh' && parts[4] === '22'))
  if (parts[4] && (+parts[4] < 1 || +parts[4] > 65535)) throw new Error('Invalid repository port')
  const path = segments.join('/')
  return `${host}${parts[4] && !defaultPort ? `:${parts[4]}` : ''}/${host === 'github.com' ? path.toLowerCase() : path}`
}
