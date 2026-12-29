import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { copySkill, hashSkill } from './skill-files'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})
async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'devhub-skills-'))
  roots.push(root)
  await mkdir(join(root, 'source', 'nested'), { recursive: true })
  await writeFile(join(root, 'source', 'SKILL.md'), '---\nname: example\n---\n')
  await writeFile(join(root, 'source', 'nested', 'example.txt'), 'original')
  return root
}

describe('Skill file snapshots', () => {
  it('copies the complete directory and detects edits and renames', async () => {
    const root = await fixture()
    const source = join(root, 'source')
    const destination = join(root, 'copy')
    const before = await hashSkill(source)
    await copySkill(source, destination)
    if (process.platform !== 'win32') expect((await stat(destination)).mode & 0o077).toBe(0)
    expect(await hashSkill(destination)).toBe(before)
    expect(await readFile(join(destination, 'nested', 'example.txt'), 'utf8')).toBe('original')
    await writeFile(join(destination, 'nested', 'example.txt'), 'changed')
    expect(await hashSkill(destination)).not.toBe(before)
    await expect(copySkill(source, destination)).rejects.toThrow()
  })
  it('preserves empty directories', async () => {
    const root = await fixture()
    await mkdir(join(root, 'source', 'empty'))
    await copySkill(join(root, 'source'), join(root, 'copy'))
    await expect(readdir(join(root, 'copy', 'empty'))).resolves.toEqual([])
  })
  it('rejects links and skills without SKILL.md', async () => {
    const root = await fixture()
    if (process.platform !== 'win32') {
      await symlink(join(root, 'source', 'SKILL.md'), join(root, 'source', 'link'))
      await expect(hashSkill(join(root, 'source'))).rejects.toThrow()
    }
    await mkdir(join(root, 'empty'))
    await expect(hashSkill(join(root, 'empty'))).rejects.toThrow()
  })
})
