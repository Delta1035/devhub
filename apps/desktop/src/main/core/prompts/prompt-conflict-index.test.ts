import { describe, expect, it } from 'vitest'
import { parsePromptConflictIndex } from './prompt-conflict-index'

describe('Git conflict index', () => {
  it('groups base, local and remote versions by validated path', () => {
    const hash = 'a'.repeat(40)
    const input = [1, 2, 3].map((stage) => `100644 ${hash} ${stage}\tprompts/example.md\0`).join('')
    expect(parsePromptConflictIndex(input)).toEqual([
      { path: 'prompts/example.md', stages: [1, 2, 3] }
    ])
  })

  it.each(['../escape.md', 'prompts/../escape.md', '.git/config', 'prompts/a\\b.md'])(
    'rejects unsafe path %s',
    (path) => {
      expect(() => parsePromptConflictIndex(`100644 ${'a'.repeat(40)} 2\t${path}\0`)).toThrow()
    }
  )

  it('rejects symlinks, malformed records and duplicate stages', () => {
    expect(() => parsePromptConflictIndex(`120000 ${'a'.repeat(40)} 2\tprompts/a.md\0`)).toThrow()
    expect(() => parsePromptConflictIndex('malformed\0')).toThrow()
    const record = `100644 ${'a'.repeat(40)} 2\tprompts/a.md\0`
    expect(() => parsePromptConflictIndex(record + record)).toThrow()
  })
})
