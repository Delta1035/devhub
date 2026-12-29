import { describe, expect, it } from 'vitest'
import { skillNameSchema, skillRepositorySchema } from './skills'

describe('Skill inputs', () => {
  it.each(['../other', 'con', 'LPT1', 'bad/name', '.hidden'])('rejects unsafe name %s', (name) => {
    expect(skillNameSchema.safeParse(name).success).toBe(false)
  })
  it.each([
    { url: 'file:///tmp/repo', branch: 'main', path: '' },
    { url: 'http://example.com/repo', branch: 'main', path: '' },
    { url: 'https://user:pass@example.com/repo', branch: 'main', path: '' },
    { url: 'https://example.com/a/../repo', branch: 'main', path: '' },
    { url: 'https://example.com/repo', branch: '-main', path: '' },
    { url: 'https://example.com/repo', branch: 'main', path: '../escape' },
    { url: 'https://example.com/repo', branch: 'main', path: '.git/config' }
  ])('rejects unsafe repository %o', (source) => {
    expect(skillRepositorySchema.safeParse(source).success).toBe(false)
  })
  it('accepts a nested skill in an HTTPS repository', () => {
    expect(
      skillRepositorySchema.safeParse({
        url: 'https://github.com/a/b',
        branch: 'main',
        path: 'skills/demo'
      }).success
    ).toBe(true)
  })
})
