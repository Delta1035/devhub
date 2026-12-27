import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPromptStore } from './prompt-store'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function createStore() {
  const root = await mkdtemp(join(tmpdir(), 'devhub-prompts-'))
  roots.push(root)
  return { root, store: createPromptStore(root) }
}

const prompt = {
  schemaVersion: 1 as const,
  id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
  title: 'Test prompt',
  type: 'review',
  tags: ['React'],
  scope: { kind: 'global' as const },
  variables: [],
  favorite: false,
  createdAt: '2026-12-26T10:00:00.000Z',
  updatedAt: '2026-12-26T10:00:00.000Z',
  body: 'hello'
}

describe('prompt store', () => {
  it('round trips documents and retains unknown front matter on edit', async () => {
    const { root, store } = await createStore()
    await store.save(prompt)
    const file = join(root, 'prompts', `${prompt.id}.md`)
    const original = await readFile(file, 'utf8')
    await writeFile(
      file,
      original.replace('schemaVersion: 1', 'extension:\n  owner: Alice\nschemaVersion: 1')
    )
    await store.save({ ...prompt, title: 'Renamed' })
    expect(await readFile(file, 'utf8')).toContain('owner: Alice')
    expect(await store.list()).toEqual([{ ...prompt, title: 'Renamed' }])
    expect(await readFile(join(root, 'devhub-prompts.yaml'), 'utf8')).toBe('schemaVersion: 1\n')
  })

  it('rejects duplicate IDs and leaves files intact', async () => {
    const { root, store } = await createStore()
    await store.save(prompt)
    const first = join(root, 'prompts', `${prompt.id}.md`)
    const original = await readFile(first, 'utf8')
    await writeFile(join(root, 'prompts', 'copy.md'), original)
    await expect(store.save({ ...prompt, title: 'changed' })).rejects.toThrow(/duplicate/i)
    expect(await readFile(first, 'utf8')).toBe(original)
  })

  it('does not overwrite a different prompt already using the target filename', async () => {
    const { root, store } = await createStore()
    await store.save(prompt)
    const existingFile = join(root, 'prompts', `${prompt.id}.md`)
    const otherId = '018f4f31-0cb2-7e8d-a2bb-5fc441834f72'
    const original = (await readFile(existingFile, 'utf8')).replace(prompt.id, otherId)
    await writeFile(existingFile, original)
    await expect(store.save(prompt)).rejects.toThrow(/already exists/)
    expect(await readFile(existingFile, 'utf8')).toBe(original)
  })

  it('rejects future versions without changing the existing file', async () => {
    const { root, store } = await createStore()
    await store.save(prompt)
    const file = join(root, 'prompts', `${prompt.id}.md`)
    const future = (await readFile(file, 'utf8')).replace('schemaVersion: 1', 'schemaVersion: 2')
    await writeFile(file, future)
    await expect(store.list()).rejects.toThrow(/schemaVersion/)
    await expect(store.save(prompt)).rejects.toThrow()
    expect(await readFile(file, 'utf8')).toBe(future)
  })

  it('preserves the old file if replacing it fails', async () => {
    const { root, store } = await createStore()
    await store.save(prompt)
    const file = join(root, 'prompts', `${prompt.id}.md`)
    const original = await readFile(file, 'utf8')
    const failingStore = createPromptStore(root, async () => {
      throw new Error('replace failed')
    })
    await expect(failingStore.save({ ...prompt, title: 'new' })).rejects.toThrow('replace failed')
    expect(await readFile(file, 'utf8')).toBe(original)
  })
})
