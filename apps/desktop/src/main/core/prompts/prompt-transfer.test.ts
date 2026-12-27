import { mkdtemp, mkdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPromptStore } from './prompt-store'
import { createPromptTransfer } from './prompt-transfer'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'devhub-transfer-'))
  roots.push(root)
  const source = join(root, 'source')
  const target = join(root, 'device')
  const exports = join(root, 'exports')
  await mkdir(exports)
  const doc = {
    schemaVersion: 1 as const,
    id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
    title: 'Example',
    type: 'review',
    tags: [],
    scope: { kind: 'global' as const },
    variables: [],
    favorite: false,
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:00:00.000Z',
    body: 'body'
  }
  await createPromptStore(source).save(doc)
  const sourceFile = join(source, 'prompts', `${doc.id}.md`)
  const raw = (await readFile(sourceFile, 'utf8')).replace(
    'schemaVersion: 1',
    'extension: preserved\nschemaVersion: 1'
  )
  await writeFile(sourceFile, raw)
  return { source, target, exports, doc, raw, transfer: createPromptTransfer(target) }
}

describe('prompt import and export', () => {
  it('imports and exports a standard directory while preserving unknown fields', async () => {
    const { source, target, exports, doc, raw, transfer } = await fixture()
    expect(await transfer.inspect(source)).toEqual({ count: 1, likelySecrets: false })
    expect(await transfer.import(source)).toBe(1)
    expect(await createPromptStore(join(target, 'prompt-vault')).list()).toEqual([doc])
    const exported = await transfer.export(exports)
    expect(await readFile(join(exported, 'prompts', `${doc.id}.md`), 'utf8')).toBe(raw)
  })

  it('rejects duplicate IDs without changing the existing vault', async () => {
    const { source, target, transfer, doc } = await fixture()
    await transfer.import(source)
    const file = join(target, 'prompt-vault', 'prompts', `${doc.id}.md`)
    const original = await readFile(file, 'utf8')
    await expect(transfer.import(source)).rejects.toThrow(/duplicate/i)
    expect(await readFile(file, 'utf8')).toBe(original)
  })

  it('warns about likely secrets before importing', async () => {
    const { source, doc, transfer } = await fixture()
    await createPromptStore(source).save({ ...doc, body: 'password = "longpassword123"' })
    expect((await transfer.inspect(source)).likelySecrets).toBe(true)
    await expect(transfer.import(source)).rejects.toThrow(/secret/i)
    expect(await transfer.import(source, true)).toBe(1)
  })

  it('rejects invalid UTF-8 instead of silently replacing bytes', async () => {
    const { source, doc, transfer } = await fixture()
    await writeFile(join(source, 'prompts', `${doc.id}.md`), Buffer.from([0xff, 0xfe]))
    await expect(transfer.inspect(source)).rejects.toThrow(/UTF-8/i)
  })

  it('rejects a different ID that would overwrite an existing path', async () => {
    const { source, target, doc, transfer } = await fixture()
    const otherId = '018f4f31-0cb2-7e8d-a2bb-5fc441834f72'
    await createPromptStore(join(target, 'prompt-vault')).save({ ...doc, id: otherId })
    const sourceFile = join(source, 'prompts', `${doc.id}.md`)
    await rename(sourceFile, join(source, 'prompts', `${otherId}.md`))
    await expect(transfer.import(source)).rejects.toThrow(/path/i)
    expect((await createPromptStore(join(target, 'prompt-vault')).list())[0]?.id).toBe(otherId)
  })

  it('does not export Git metadata', async () => {
    const { source, target, exports, transfer } = await fixture()
    await transfer.import(source)
    await mkdir(join(target, 'prompt-vault', '.git'))
    await writeFile(join(target, 'prompt-vault', '.git', 'config'), 'private local state')
    const exported = await transfer.export(exports)
    await expect(stat(join(exported, '.git'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('never replaces an existing export directory', async () => {
    const { target, exports } = await fixture()
    const existing = join(exports, 'devhub-prompts-fixed')
    await mkdir(existing)
    await writeFile(join(existing, 'important.txt'), 'keep')
    await expect(createPromptTransfer(target, () => 'fixed').export(exports)).rejects.toThrow()
    expect(await readFile(join(existing, 'important.txt'), 'utf8')).toBe('keep')
  })

  it('rejects symbolic links in an imported directory', async (context) => {
    const { source, doc, transfer } = await fixture()
    try {
      await symlink(join(source, 'prompts', `${doc.id}.md`), join(source, 'prompts', 'link.md'))
    } catch (error) {
      if (process.platform === 'win32' && (error as NodeJS.ErrnoException).code === 'EPERM')
        return context.skip()
      throw error
    }
    await expect(transfer.inspect(source)).rejects.toThrow(/symbolic link/i)
  })
})
