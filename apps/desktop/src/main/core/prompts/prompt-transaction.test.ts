import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPromptTransaction } from './prompt-transaction'

const roots: string[] = []
const validate = async (path: string): Promise<void> => {
  await readFile(join(path, 'value'), 'utf8')
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'devhub-transaction-'))
  roots.push(root)
  const current = join(root, 'prompt-vault')
  const stage = join(root, 'prompt-vault.next')
  await mkdir(current)
  await mkdir(stage)
  await writeFile(join(current, 'value'), 'old')
  await writeFile(join(stage, 'value'), 'new')
  return { root, current, stage }
}

describe('prompt transaction', () => {
  it('publishes a validated candidate and removes the old backup', async () => {
    const { root, current } = await fixture()
    const transaction = createPromptTransaction(root, validate)
    await transaction.publish()
    expect(await readFile(join(current, 'value'), 'utf8')).toBe('new')
    expect(await readdir(root)).toEqual(['prompt-vault'])
  })

  it('recovers the original library after interruption during publish', async () => {
    const { root, current, stage } = await fixture()
    const { rename } = await import('node:fs/promises')
    const transaction = createPromptTransaction(root, validate, async (from, to) => {
      if (String(from) === stage) throw new Error('simulated interruption')
      await rename(from, to)
    })
    await expect(transaction.publish()).rejects.toThrow('simulated interruption')
    await createPromptTransaction(root, validate).recover()
    expect(await readFile(join(current, 'value'), 'utf8')).toBe('old')
    expect(await readFile(join(stage, 'value'), 'utf8')).toBe('new')
  })

  it('recovers a resolution transaction without touching the retained conflict', async () => {
    const { root, current, stage } = await fixture()
    const resolution = join(root, 'prompt-vault.resolution')
    await mkdir(resolution)
    await writeFile(join(resolution, 'value'), 'resolved')
    const { rename } = await import('node:fs/promises')
    const transaction = createPromptTransaction(
      root,
      validate,
      async (from, to) => {
        if (String(from) === resolution) throw new Error('interrupted')
        await rename(from, to)
      },
      'resolution'
    )
    await expect(transaction.publish()).rejects.toThrow('interrupted')
    await createPromptTransaction(root, validate).recover()
    expect(await readFile(join(current, 'value'), 'utf8')).toBe('old')
    expect(await readFile(join(stage, 'value'), 'utf8')).toBe('new')
    expect(await readFile(join(resolution, 'value'), 'utf8')).toBe('resolved')
  })

  it('recovers a uniquely named import candidate after interruption', async () => {
    const { root, current } = await fixture()
    const name = 'import-018f4f31-0cb2-7e8d-a2bb-5fc441834f71'
    const candidate = join(root, `prompt-vault.${name}`)
    await mkdir(candidate)
    await writeFile(join(candidate, 'value'), 'imported')
    const { rename } = await import('node:fs/promises')
    const transaction = createPromptTransaction(
      root,
      validate,
      async (from, to) => {
        if (String(from) === candidate) throw new Error('interrupted')
        await rename(from, to)
      },
      name
    )
    await expect(transaction.publish()).rejects.toThrow('interrupted')
    await createPromptTransaction(root, validate).recover()
    expect(await readFile(join(current, 'value'), 'utf8')).toBe('old')
    expect(await readFile(join(candidate, 'value'), 'utf8')).toBe('imported')
  })

  it('rejects a pre-existing backup without touching either copy', async () => {
    const { root, current } = await fixture()
    await mkdir(join(root, 'prompt-vault.previous'))
    await expect(createPromptTransaction(root, validate).publish()).rejects.toThrow(/backup/i)
    expect(await readFile(join(current, 'value'), 'utf8')).toBe('old')
  })

  it('restores the original if it changed while the candidate was prepared', async () => {
    const { root, current, stage } = await fixture()
    const { rename } = await import('node:fs/promises')
    const transaction = createPromptTransaction(root, validate, rename, 'next', async () => {
      throw new Error('original changed')
    })
    await expect(transaction.publish()).rejects.toThrow('original changed')
    expect(await readFile(join(current, 'value'), 'utf8')).toBe('old')
    expect(await readFile(join(stage, 'value'), 'utf8')).toBe('new')
  })

  it('restores the backup and preserves a candidate that fails recovery validation', async () => {
    const { root, current, stage } = await fixture()
    const { rename } = await import('node:fs/promises')
    await writeFile(
      join(root, 'prompt-vault-transaction.json'),
      JSON.stringify({ version: 1, hadRoot: true })
    )
    await rename(current, join(root, 'prompt-vault.previous'))
    await rename(stage, current)
    await writeFile(join(current, 'value'), 'invalid')
    const check = async (path: string): Promise<void> => {
      if ((await readFile(join(path, 'value'), 'utf8')) === 'invalid')
        throw new Error('invalid candidate')
    }
    await expect(createPromptTransaction(root, check).recover()).rejects.toThrow(/rolled back/)
    expect(await readFile(join(current, 'value'), 'utf8')).toBe('old')
    expect(await readFile(join(stage, 'value'), 'utf8')).toBe('invalid')
  })
})
