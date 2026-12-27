import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPromptStore } from './prompt-store'
import { snapshotPromptVault } from './prompt-vault-snapshot'

let root = ''
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})

describe('prompt vault snapshot', () => {
  it('detects external changes to document contents and manifest metadata', async () => {
    root = await mkdtemp(join(tmpdir(), 'devhub-vault-snapshot-'))
    const store = createPromptStore(root)
    const doc = {
      schemaVersion: 1 as const,
      id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
      title: 'Test',
      type: 'review',
      tags: [],
      scope: { kind: 'global' as const },
      variables: [],
      favorite: false,
      createdAt: '2026-12-26T10:00:00.000Z',
      updatedAt: '2026-12-26T10:00:00.000Z',
      body: 'first'
    }
    await store.save(doc)
    const first = await snapshotPromptVault(root)
    await store.save({ ...doc, body: 'second' })
    const second = await snapshotPromptVault(root)
    expect(second).not.toBe(first)
    await writeFile(join(root, 'devhub-prompts.yaml'), 'schemaVersion: 1\nextension: changed\n')
    expect(await snapshotPromptVault(root)).not.toBe(second)
  })
})
