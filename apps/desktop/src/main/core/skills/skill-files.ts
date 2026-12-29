import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { chmod, lstat, mkdir, open, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

interface SkillFile {
  path: string[]
  data: Buffer | null
  mode: number
}

async function snapshot(root: string): Promise<SkillFile[]> {
  const files: SkillFile[] = []
  let bytes = 0
  let count = 0
  async function visit(parts: string[]): Promise<void> {
    const path = join(root, ...parts)
    const info = await lstat(path)
    if (info.isSymbolicLink()) throw new Error('SKILL_UNSAFE')
    if (info.isDirectory()) {
      if (parts.length) files.push({ path: parts, data: null, mode: info.mode & 0o777 })
      for (const name of (await readdir(path)).sort()) {
        if (++count > 5000 || parts.length > 30) throw new Error('SKILL_TOO_LARGE')
        await visit([...parts, name])
      }
    } else if (info.isFile()) {
      bytes += info.size
      if (bytes > 128 * 1024 * 1024 || info.size > 32 * 1024 * 1024)
        throw new Error('SKILL_TOO_LARGE')
      const handle = await open(
        path,
        constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW)
      )
      let data: Buffer
      try {
        const opened = await handle.stat()
        if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino)
          throw new Error('SKILL_CHANGED')
        data = await handle.readFile()
      } finally {
        await handle.close()
      }
      const after = await lstat(path)
      if (
        !after.isFile() ||
        after.isSymbolicLink() ||
        info.dev !== after.dev ||
        info.ino !== after.ino ||
        info.size !== after.size ||
        info.mtimeMs !== after.mtimeMs ||
        data.length !== info.size
      )
        throw new Error('SKILL_CHANGED')
      files.push({ path: parts, data, mode: info.mode & 0o777 })
    } else throw new Error('SKILL_UNSAFE')
  }
  await visit([])
  if (!files.some((file) => file.data && file.path.length === 1 && file.path[0] === 'SKILL.md'))
    throw new Error('SKILL_INVALID')
  return files
}
function digest(files: SkillFile[]): string {
  const hash = createHash('sha256')
  for (const file of files) {
    hash
      .update(JSON.stringify(file.path))
      .update('\0')
      .update(file.data === null ? 'directory' : String(file.data.length))
      .update('\0')
    if (process.platform !== 'win32' && file.data !== null)
      hash.update(String(file.mode & 0o111)).update('\0')
    if (file.data) hash.update(file.data)
  }
  return hash.digest('hex')
}
export async function hashSkill(root: string): Promise<string> {
  return digest(await snapshot(root))
}
export async function copySkill(source: string, destination: string): Promise<string> {
  const files = await snapshot(source)
  await mkdir(destination, { mode: 0o700 })
  for (const file of files) {
    if (file.data === null) {
      await mkdir(join(destination, ...file.path), { recursive: true, mode: 0o700 })
      continue
    }
    const parent = join(destination, ...file.path.slice(0, -1))
    await mkdir(parent, { recursive: true })
    const target = join(destination, ...file.path)
    await writeFile(target, file.data, { flag: 'wx', mode: file.mode })
    if (process.platform !== 'win32') await chmod(target, file.mode)
  }
  if (process.platform !== 'win32') {
    for (const file of [...files].reverse()) {
      if (file.data === null) await chmod(join(destination, ...file.path), file.mode)
    }
  }
  return digest(files)
}
