import type { DevhubApi, PromptDocument, PromptQuery, PromptView } from '@devhub/shared'
import {
  createPromptDraft,
  draftFromPrompt,
  preparePrompt,
  promptSecretWarning,
  renderPromptPreview,
  type PromptDraft
} from './prompt-draft'

type PromptApi = Pick<DevhubApi, 'listPrompts' | 'savePrompt' | 'deletePrompt' | 'recordPromptUse'>
interface PromptState {
  rows: PromptView[]
  query: PromptQuery
  selectedId: string | null
  draft: PromptDraft | null
  values: Record<string, string>
  loading: boolean
  saving: boolean
  error: string | null
  secretWarning: boolean
  staleDraft: boolean
}
interface ControllerDeps {
  api: PromptApi
  clipboard: (text: string) => Promise<void>
  now: () => string
  newId: () => string
}

export interface PromptController {
  subscribe(listener: () => void): () => void
  getSnapshot(): PromptState
  load(): Promise<void>
  select(id: string): void
  create(): void
  patchDraft(patch: Partial<PromptDraft>): void
  save(force?: boolean): Promise<void>
  remove(): Promise<void>
  copy(): Promise<void>
  setQuery(query: PromptQuery): void
  setValue(name: string, value: string): void
  dismissWarning(): void
  discardDraft(): void
  visible(): PromptView[]
}

export function createPromptController({
  api,
  clipboard,
  now,
  newId
}: ControllerDeps): PromptController {
  let state: PromptState = {
    rows: [],
    query: {},
    selectedId: null,
    draft: null,
    values: {},
    loading: false,
    saving: false,
    error: null,
    secretWarning: false,
    staleDraft: false
  }
  const listeners = new Set<() => void>()
  const drafts = new Map<string, PromptDraft>()
  const bases = new Map<string, PromptDocument | null>()
  const stale = new Set<string>()
  let loadSequence = 0
  const update = (patch: Partial<PromptState>): void => {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : String(error)

  async function load(): Promise<void> {
    const sequence = ++loadSequence
    update({ loading: true, error: null })
    try {
      const rows = await api.listPrompts()
      if (sequence !== loadSequence) return
      if (!state.saving) {
        for (const id of drafts.keys()) {
          const base = bases.get(id)
          const current = rows.find((row) => row.document.id === id)?.document
          if (
            base === null
              ? Boolean(current)
              : base !== undefined && (!current || JSON.stringify(current) !== JSON.stringify(base))
          )
            stale.add(id)
        }
      }
      const selected =
        state.selectedId && rows.find((row) => row.document.id === state.selectedId)?.document
      const refresh = !state.saving && selected && !drafts.has(selected.id)
      if (refresh) bases.set(selected.id, selected)
      update({
        rows,
        loading: false,
        ...(refresh ? { draft: draftFromPrompt(selected) } : {}),
        staleDraft: state.selectedId ? stale.has(state.selectedId) : false
      })
    } catch (error) {
      if (sequence !== loadSequence) return
      update({ loading: false, error: errorText(error) })
    }
  }

  function select(id: string): void {
    if (state.saving) return
    const document = state.rows.find((row) => row.document.id === id)?.document
    const draft = drafts.get(id) ?? (document ? draftFromPrompt(document) : null)
    if (draft) {
      if (!bases.has(id)) bases.set(id, document ?? null)
      update({
        selectedId: id,
        draft,
        values: {},
        error: null,
        secretWarning: false,
        staleDraft: stale.has(id)
      })
    }
  }

  function create(): void {
    if (state.saving) return
    const draft = createPromptDraft(newId(), now())
    drafts.set(draft.id, draft)
    bases.set(draft.id, null)
    update({
      selectedId: draft.id,
      draft,
      values: {},
      error: null,
      secretWarning: false,
      staleDraft: false
    })
  }

  function patchDraft(patch: Partial<PromptDraft>): void {
    if (!state.draft || state.saving) return
    const draft = { ...state.draft, ...patch }
    drafts.set(draft.id, draft)
    update({ draft, secretWarning: false })
  }

  async function save(force = false): Promise<void> {
    if (!state.draft || state.saving) return
    if (state.staleDraft) {
      update({ error: '提示词已变化，请先复制草稿或重新加载最新版本' })
      return
    }
    if (!force && promptSecretWarning(state.draft)) {
      update({ secretWarning: true })
      return
    }
    update({ saving: true, error: null, secretWarning: false })
    try {
      const id = state.draft.id
      const expected = bases.get(id) ?? null
      const saved = await api.savePrompt(preparePrompt(state.draft, now()), expected)
      drafts.delete(saved.id)
      stale.delete(saved.id)
      bases.set(saved.id, saved)
      const rows = await api.listPrompts()
      update({ rows, draft: draftFromPrompt(saved), saving: false, staleDraft: false })
    } catch (error) {
      update({ saving: false, error: errorText(error) })
      if (errorText(error).includes('Prompt changed since editing began') && state.selectedId) {
        stale.add(state.selectedId)
        update({ staleDraft: true })
        const rows = await api.listPrompts().catch(() => state.rows)
        update({ rows })
      }
    }
  }

  async function remove(): Promise<void> {
    if (!state.selectedId || state.saving) return
    if (state.staleDraft) {
      update({ error: '提示词已变化，请先重新加载最新版本' })
      return
    }
    const id = state.selectedId
    update({ saving: true, error: null })
    try {
      if (state.rows.some((row) => row.document.id === id)) {
        const expected = bases.get(id)
        if (!expected) throw new Error('Prompt changed since editing began')
        await api.deletePrompt(id, expected)
      }
      drafts.delete(id)
      bases.delete(id)
      stale.delete(id)
      update({
        rows: state.rows.filter((row) => row.document.id !== id),
        selectedId: null,
        draft: null,
        saving: false
      })
    } catch (error) {
      update({ saving: false, error: errorText(error) })
      if (errorText(error).includes('Prompt changed since editing began') && state.selectedId) {
        stale.add(state.selectedId)
        const rows = await api.listPrompts().catch(() => state.rows)
        update({ rows, staleDraft: true })
      }
    }
  }

  async function copy(): Promise<void> {
    if (!state.draft) return
    const id = state.draft.id
    const saved = state.rows.some((row) => row.document.id === id)
    const result = renderPromptPreview(state.draft, state.values)
    if (result.error) {
      update({ error: result.error })
      return
    }
    try {
      await clipboard(result.text)
      if (saved) await api.recordPromptUse(id)
      update({ error: null })
    } catch (error) {
      update({ error: errorText(error) })
    }
  }

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot: (): PromptState => state,
    load,
    select,
    create,
    patchDraft,
    save,
    remove,
    copy,
    setQuery: (query: PromptQuery): void => update({ query }),
    setValue: (name: string, value: string): void =>
      update({ values: { ...state.values, [name]: value } }),
    dismissWarning: (): void => update({ secretWarning: false }),
    discardDraft: (): void => {
      if (!state.selectedId) return
      const id = state.selectedId
      const latest = state.rows.find((row) => row.document.id === id)?.document
      drafts.delete(id)
      stale.delete(id)
      if (latest) bases.set(id, latest)
      else bases.delete(id)
      update({
        draft: latest ? draftFromPrompt(latest) : null,
        selectedId: latest ? id : null,
        staleDraft: false,
        error: null,
        secretWarning: false
      })
    },
    visible: (): PromptView[] =>
      [
        ...state.rows,
        ...[...drafts.values()]
          .filter((draft) => !state.rows.some((row) => row.document.id === draft.id))
          .map((draft) => ({
            document: {
              ...draft,
              tags: draft.tags
                .split(',')
                .map((tag) => tag.trim())
                .filter(Boolean),
              scope:
                draft.scopeKind === 'global'
                  ? { kind: 'global' as const }
                  : { kind: 'repository' as const, repositoryKey: draft.repositoryKey }
            },
            projects: []
          }))
      ].filter(({ document }) => {
        const query = state.query
        const term = query.search?.trim().toLowerCase()
        return (
          (!term ||
            [document.title, document.description ?? '', document.body, ...document.tags].some(
              (value) => value.toLowerCase().includes(term)
            )) &&
          (!query.type || document.type === query.type) &&
          (!query.repositoryKey ||
            (document.scope.kind === 'repository' &&
              document.scope.repositoryKey === query.repositoryKey)) &&
          (!query.tag ||
            document.tags.some((tag) => tag.toLowerCase() === query.tag!.toLowerCase())) &&
          (query.favorite === undefined || document.favorite === query.favorite)
        )
      })
  }
}
