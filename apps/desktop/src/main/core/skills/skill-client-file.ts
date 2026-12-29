import { lstat, readlink, realpath } from 'node:fs/promises'
import { hashSkill } from './skill-files'

export interface SkillLink {
  target: string
  resolved: string
}
export interface ClientSkillSnapshot {
  hash: string
  source: string
  link: SkillLink | null
}

export async function inspectClientSkill(path: string): Promise<ClientSkillSnapshot> {
  const info = await lstat(path)
  if (!info.isSymbolicLink()) return { hash: await hashSkill(path), source: path, link: null }
  const target = await readlink(path)
  const resolved = await realpath(path)
  const hash = await hashSkill(resolved)
  const after = await lstat(path)
  if (
    !after.isSymbolicLink() ||
    after.dev !== info.dev ||
    after.ino !== info.ino ||
    (await readlink(path)) !== target ||
    (await realpath(path)) !== resolved
  )
    throw new Error('SKILL_CHANGED')
  return { hash, source: resolved, link: { target, resolved } }
}
export function sameLink(a: SkillLink | null, b: SkillLink | null): boolean {
  return a === null ? b === null : b !== null && a.target === b.target && a.resolved === b.resolved
}
