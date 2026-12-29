import {
  lstat,
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  readlink,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createPromptGitRunner } from '../prompts/prompt-git-runner'
import { createSkillApi } from '../api/skill-api'

const roots: string[] = []
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'devhub-skill-service-'))
  roots.push(root)
  const home = join(root, 'home')
  const data = join(root, 'data')
  await mkdir(home)
  const git = createPromptGitRunner(join(root, 'git'))
  return { root, home, data, git, api: createSkillApi(data, git, home) }
}
async function skill(root: string, name: string, text: string) {
  const dir = join(root, name)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'SKILL.md'), text)
  return dir
}

describe('Skill API and real client files', () => {
  it('imports without modifying originals and toggles clients independently with backups', async () => {
    const { home, data, api, git } = await fixture()
    const claude = join(home, '.claude', 'skills')
    const original = await skill(claude, 'example', 'original')
    await skill(claude, 'other', 'unmanaged')
    expect(await api.importSkills('claude')).toEqual({ imported: 2, skipped: 0 })
    expect(await readFile(join(original, 'SKILL.md'), 'utf8')).toBe('original')
    await api.setSkillEnabled('example', 'codex', true)
    expect(await readFile(join(home, '.codex', 'skills', 'example', 'SKILL.md'), 'utf8')).toBe(
      'original'
    )
    await api.setSkillEnabled('example', 'claude', false)
    expect(await readdir(claude)).toEqual(['other'])
    const backups = join(home, '.claude', '.devhub-skill-backups')
    const [backup] = await readdir(backups)
    expect(await readFile(join(backups, backup!, 'SKILL.md'), 'utf8')).toBe('original')
    expect(await readFile(join(claude, 'other', 'SKILL.md'), 'utf8')).toBe('unmanaged')
    await api.setSkillEnabled('example', 'codex', false)
    const backupPath = await api.uninstallSkill('example')
    expect(backupPath.startsWith(data)).toBe(true)
    expect(await readFile(join(backupPath, 'SKILL.md'), 'utf8')).toBe('original')
    expect((await api.listSkills()).map((row) => row.name)).toEqual(['other'])
    const [backupRecord] = await api.listSkillBackups()
    expect(backupRecord).toMatchObject({ name: 'example', reason: 'uninstall' })
    await api.restoreSkillBackup(backupRecord!.id)
    await expect(api.restoreSkillBackup(backupRecord!.id)).rejects.toThrow('同名')
    await api.setSkillEnabled('example', 'claude', true)
    expect(await readFile(join(original, 'SKILL.md'), 'utf8')).toBe('original')
    await git.dispose?.()
  })
  it('refuses collisions and external changes without overwriting either', async () => {
    const { home, api, git } = await fixture()
    const claude = join(home, '.claude', 'skills')
    await skill(claude, 'demo', 'one')
    await api.importSkills('claude')
    const codex = join(home, '.codex', 'skills')
    await skill(codex, 'demo', 'unmanaged')
    expect(await api.importSkills('codex')).toEqual({ imported: 0, skipped: 1 })
    await expect(api.setSkillEnabled('demo', 'codex', true)).rejects.toThrow('同名')
    await writeFile(join(claude, 'demo', 'SKILL.md'), 'edited externally')
    await expect(api.setSkillEnabled('demo', 'claude', false)).rejects.toThrow('变化')
    expect(await readFile(join(codex, 'demo', 'SKILL.md'), 'utf8')).toBe('unmanaged')
    expect(await readFile(join(claude, 'demo', 'SKILL.md'), 'utf8')).toBe('edited externally')
    await api.releaseSkill('demo', 'claude')
    expect(await readFile(join(claude, 'demo', 'SKILL.md'), 'utf8')).toBe('edited externally')
    await git.dispose?.()
  })
  it.skipIf(process.platform === 'win32')(
    'retains an interrupted operation and protects an unsafe backup link',
    async () => {
      const { home, data, api, git } = await fixture()
      const root = join(home, '.claude', 'skills')
      await skill(root, 'demo', 'original')
      await api.importSkills('claude')
      await symlink(home, join(home, '.claude', '.devhub-skill-backups'), 'dir')
      await expect(api.setSkillEnabled('demo', 'claude', false)).rejects.toThrow('不安全')
      const restarted = createSkillApi(data, git, home)
      expect((await restarted.listSkills())[0]?.attention).toBe('claude')
      await expect(restarted.setSkillEnabled('demo', 'claude', false)).rejects.toThrow('未完成')
      await restarted.releaseSkill('demo', 'claude')
      expect(await readFile(join(root, 'demo', 'SKILL.md'), 'utf8')).toBe('original')
      await git.dispose?.()
    }
  )
  it.skipIf(process.platform === 'win32')(
    'imports and disables a linked Skill without changing its target',
    async () => {
      const { home, root, api, git } = await fixture()
      const target = await skill(root, 'shared', 'linked content')
      const clientRoot = join(home, '.claude', 'skills')
      await mkdir(clientRoot, { recursive: true })
      const link = join(clientRoot, 'demo')
      await symlink(target, link, 'dir')
      expect(await api.importSkills('claude')).toEqual({ imported: 1, skipped: 0 })
      expect((await lstat(link)).isSymbolicLink()).toBe(true)
      await api.setSkillEnabled('demo', 'codex', true)
      await api.setSkillEnabled('demo', 'claude', false)
      const backups = join(home, '.claude', '.devhub-skill-backups')
      const [saved] = await readdir(backups)
      expect(await readlink(join(backups, saved!))).toBe(target)
      expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toBe('linked content')
      await api.setSkillEnabled('demo', 'claude', true)
      expect((await lstat(link)).isDirectory()).toBe(true)
      expect(await readFile(join(link, 'SKILL.md'), 'utf8')).toBe('linked content')
      await git.dispose?.()
    }
  )
  it.skipIf(process.platform === 'win32')(
    'does not move a link retargeted to an identical Skill',
    async () => {
      const { home, root, api, git } = await fixture()
      const first = await skill(root, 'first', 'same')
      const second = await skill(root, 'second', 'same')
      const clientRoot = join(home, '.codex', 'skills')
      await mkdir(clientRoot, { recursive: true })
      const link = join(clientRoot, 'demo')
      await symlink(first, link, 'dir')
      await api.importSkills('codex')
      await rm(link)
      await symlink(second, link, 'dir')
      await expect(api.setSkillEnabled('demo', 'codex', false)).rejects.toThrow('变化')
      expect(await readlink(link)).toBe(second)
      await git.dispose?.()
    }
  )
})
