import {
  containsLikelyPromptSecret,
  normalizeRepositoryKey,
  promptDocumentSchema,
  renderPromptTemplate,
  type PromptDocument
} from '@devhub/shared'

export type PromptDraft = Omit<PromptDocument, 'tags' | 'scope'> & {
  tags: string
  scopeKind: 'global' | 'repository'
  repositoryKey: string
}

export function createPromptDraft(id: string, now: string): PromptDraft {
  return {
    schemaVersion: 1,
    id,
    title: '',
    description: '',
    type: 'other',
    tags: '',
    scopeKind: 'global',
    repositoryKey: '',
    variables: [],
    favorite: false,
    createdAt: now,
    updatedAt: now,
    body: ''
  }
}

export function draftFromPrompt(prompt: PromptDocument): PromptDraft {
  const { tags, scope, ...rest } = prompt
  return {
    ...rest,
    tags: tags.join(', '),
    scopeKind: scope.kind,
    repositoryKey: scope.kind === 'repository' ? scope.repositoryKey : ''
  }
}

export function preparePrompt(draft: PromptDraft, now: string): PromptDocument {
  const { scopeKind, repositoryKey, tags, ...rest } = draft
  return promptDocumentSchema.parse({
    ...rest,
    tags: tags
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean),
    scope:
      scopeKind === 'global'
        ? { kind: 'global' }
        : {
            kind: 'repository',
            repositoryKey: normalizeRepositoryKey(repositoryKey)
          },
    updatedAt: now
  })
}

export function renderPromptPreview(
  draft: PromptDraft,
  values: Record<string, string>
): { text: string; error?: string } {
  try {
    return { text: renderPromptTemplate(draft.body, draft.variables, values) }
  } catch (error) {
    return { text: '', error: error instanceof Error ? error.message : String(error) }
  }
}

export function promptSecretWarning(draft: PromptDraft): boolean {
  return containsLikelyPromptSecret(draft.body, draft.variables)
}
