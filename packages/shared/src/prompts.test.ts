import { describe, expect, it } from 'vitest'
import {
  containsLikelyPromptSecret,
  normalizeRepositoryKey,
  promptDocumentSchema,
  renderPromptTemplate
} from './prompts'

describe('prompt templates', () => {
  const variables = [
    { name: 'code', required: true },
    { name: 'focus', required: false, default: 'correctness' }
  ]

  it('substitutes declared variables literally and uses defaults', () => {
    expect(renderPromptTemplate('{{code}}: {{focus}}', variables, { code: '{{focus}}' })).toBe(
      '{{focus}}: correctness'
    )
  })

  it('reports invalid, unknown, duplicate and missing variables', () => {
    expect(() => renderPromptTemplate('{{missing}}', variables, {})).toThrow(/missing.*1:1/)
    expect(() => renderPromptTemplate('{{bad-name}}', variables, {})).toThrow(/1:1/)
    expect(() => renderPromptTemplate('{{code}}', variables, {})).toThrow(/code/)
    expect(() => renderPromptTemplate('', [variables[0]!, variables[0]!], {})).toThrow(/code/)
  })
})

it('detects likely secrets in prompt text and variable defaults', () => {
  expect(containsLikelyPromptSecret('password = "longpassword123"', [])).toBe(true)
  expect(
    containsLikelyPromptSecret('safe', [
      { name: 'token', required: false, default: 'ghp_12345678901234567890' }
    ])
  ).toBe(true)
  expect(containsLikelyPromptSecret('ordinary instructions', [])).toBe(false)
})

it('normalizes and deduplicates tags without changing their display case', () => {
  const prompt = promptDocumentSchema.parse({
    schemaVersion: 1,
    id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
    title: 'Review',
    type: 'review',
    tags: [' React ', 'react', 'Straße', 'STRASSE'],
    scope: { kind: 'global' },
    variables: [],
    favorite: false,
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:00:00.000Z',
    body: ''
  })
  expect(prompt.tags).toEqual(['React', 'Straße'])
})

describe('repository keys', () => {
  it('normalizes GitHub HTTPS and SSH to the same key', () => {
    expect(normalizeRepositoryKey('https://github.com/Delta1035/DevHub.git')).toBe(
      'github.com/delta1035/devhub'
    )
    expect(normalizeRepositoryKey('git@github.com:Delta1035/DevHub.git')).toBe(
      'github.com/delta1035/devhub'
    )
  })

  it('preserves self-hosted case, port and namespace', () => {
    expect(normalizeRepositoryKey('ssh://git@Example.com:2222/git/Team/Tools/Repo.git')).toBe(
      'example.com:2222/git/Team/Tools/Repo'
    )
    expect(normalizeRepositoryKey('ssh://git@example.com:443/Team/Repo.git')).toBe(
      'example.com:443/Team/Repo'
    )
    expect(normalizeRepositoryKey('example.com:443/Team/Repo')).toBe('example.com:443/Team/Repo')
  })

  it.each(['https://example.com/a/../repo', 'https://example.com/a/b?token=x', 'file:///a/b'])(
    'rejects ambiguous address %s',
    (address) => expect(() => normalizeRepositoryKey(address)).toThrow()
  )
})
