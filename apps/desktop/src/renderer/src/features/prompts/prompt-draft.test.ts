import { describe, expect, it } from 'vitest'
import {
  createPromptDraft,
  preparePrompt,
  promptSecretWarning,
  renderPromptPreview
} from './prompt-draft'

describe('prompt draft', () => {
  it('creates a valid global document and normalizes edited tags', () => {
    const draft = createPromptDraft(
      '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
      '2026-12-26T10:00:00.000Z'
    )
    const prompt = preparePrompt(
      { ...draft, title: 'Example', tags: ' React, react, ui ' },
      '2026-12-27T10:00:00.000Z'
    )
    expect(prompt.tags).toEqual(['React', 'ui'])
    expect(prompt.scope).toEqual({ kind: 'global' })
    expect(prompt.updatedAt).toBe('2026-12-27T10:00:00.000Z')
  })

  it('validates repository scope and declared variables', () => {
    const draft = createPromptDraft(
      '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
      '2026-12-26T10:00:00.000Z'
    )
    expect(() =>
      preparePrompt(
        { ...draft, title: 'X', repositoryKey: 'not a repository', scopeKind: 'repository' },
        draft.createdAt
      )
    ).toThrow()
    expect(() =>
      preparePrompt(
        { ...draft, title: 'X', variables: [{ name: 'bad-name', required: true }] },
        draft.createdAt
      )
    ).toThrow()
  })

  it('returns preview errors and warns about likely credentials without exposing the value', () => {
    const draft = createPromptDraft(
      '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
      '2026-12-26T10:00:00.000Z'
    )
    draft.variables = [{ name: 'code', required: true }]
    draft.body = '{{code}}'
    expect(renderPromptPreview(draft, {}).error).toBeTruthy()
    expect(renderPromptPreview(draft, { code: 'hello' }).text).toBe('hello')
    expect(promptSecretWarning({ ...draft, body: 'password = "longpassword123"' })).toBe(true)
    expect(promptSecretWarning(draft)).toBe(false)
  })
})
