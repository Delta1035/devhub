import { mkdtemp, mkdir, lstat, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { SkillRepository } from '@devhub/shared'
import type { PromptGitRunner } from '../prompts/prompt-git-runner'
import { copySkill } from './skill-files'

export async function fetchSkill(
  dataDir: string,
  source: SkillRepository,
  destination: string,
  git: PromptGitRunner
): Promise<string> {
  await mkdir(dataDir, { recursive: true })
  const work = await mkdtemp(join(dataDir, 'skill-fetch-'))
  try {
    await git.init(work)
    if ((await git.run(work, ['fetch', '--depth=1', '--', source.url, source.branch])).code !== 0)
      throw new Error('SKILL_FETCH_FAILED')
    const tree = await git.run(work, ['ls-tree', '-r', '-z', 'FETCH_HEAD'])
    if (tree.code !== 0) throw new Error('SKILL_FETCH_FAILED')
    const selected = source.path.toLowerCase()
    for (const record of tree.stdout.split('\0')) {
      if (!record) continue
      const separator = record.indexOf('\t')
      if (separator < 0) throw new Error('SKILL_UNSAFE')
      const mode = record.slice(0, 6)
      const path = record.slice(separator + 1).toLowerCase()
      if (
        (mode === '120000' || mode === '160000') &&
        (!selected ||
          path === selected ||
          path.startsWith(`${selected}/`) ||
          selected.startsWith(`${path}/`))
      )
        throw new Error('SKILL_UNSAFE')
    }
    if ((await git.run(work, ['checkout', '--detach', 'FETCH_HEAD'])).code !== 0)
      throw new Error('SKILL_FETCH_FAILED')
    await rm(join(work, '.git'), { recursive: true, force: true })
    let path = work
    for (const part of source.path ? source.path.split('/') : []) {
      path = join(path, part)
      const info = await lstat(path)
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('SKILL_UNSAFE')
    }
    return await copySkill(path, destination)
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
