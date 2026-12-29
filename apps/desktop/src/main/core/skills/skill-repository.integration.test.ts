import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createPromptGitRunner } from '../prompts/prompt-git-runner'
import { createSkillApi } from '../api/skill-api'

const roots: string[] = []
const servers: Server[] = []
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
  )
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})
function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, {
    cwd,
    stdio: 'pipe',
    env: {
      ...process.env,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null'
    }
  })
}
async function serverFor(root: string): Promise<string> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const child = spawn('git', ['http-backend'], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: root,
        GIT_HTTP_EXPORT_ALL: '1',
        PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1),
        REQUEST_METHOD: req.method,
        CONTENT_TYPE: req.headers['content-type'] ?? '',
        CONTENT_LENGTH: req.headers['content-length'] ?? ''
      }
    })
    const chunks: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.stderr.resume()
    req.pipe(child.stdin)
    child.on('close', () => {
      const response = Buffer.concat(chunks)
      const split = response.indexOf('\r\n\r\n')
      if (split < 0) {
        res.writeHead(500)
        res.end()
        return
      }
      const headers = response.subarray(0, split).toString().split('\r\n')
      for (const header of headers) {
        const index = header.indexOf(':')
        if (index < 0) continue
        const key = header.slice(0, index)
        const value = header.slice(index + 1).trim()
        if (key.toLowerCase() === 'status') res.statusCode = Number(value.split(' ')[0])
        else res.setHeader(key, value)
      }
      res.end(response.subarray(split + 4))
    })
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No test port')
  return `http://127.0.0.1:${address.port}/remote.git`
}

it('installs and updates through a real Git HTTP server and retains the old version', async () => {
  const root = await mkdtemp(join(tmpdir(), 'devhub-skill-git-'))
  roots.push(root)
  const work = join(root, 'work')
  const home = join(root, 'home')
  await mkdir(work)
  await mkdir(home)
  git(root, 'init', '--bare', '--initial-branch=main', 'remote.git')
  git(work, 'init', '--initial-branch=main')
  git(work, 'config', 'user.name', 'Test')
  git(work, 'config', 'user.email', 'test@example.com')
  await mkdir(join(work, 'skills', 'demo'), { recursive: true })
  const file = join(work, 'skills', 'demo', 'SKILL.md')
  await writeFile(file, 'first')
  git(work, 'add', '.')
  git(work, 'commit', '-m', 'first')
  git(work, 'remote', 'add', 'origin', join(root, 'remote.git'))
  git(work, 'push', 'origin', 'main')
  const url = await serverFor(root)
  const runner = createPromptGitRunner(join(root, 'tools'))
  const api = createSkillApi(join(root, 'data'), runner, home)
  try {
    await api.installSkill('demo', { url, branch: 'main', path: 'skills/demo' })
    await api.setSkillEnabled('demo', 'claude', true)
    expect(await readFile(join(home, '.claude', 'skills', 'demo', 'SKILL.md'), 'utf8')).toBe(
      'first'
    )
    await expect(api.updateSkill('demo')).rejects.toThrow('先在所有客户端停用')
    await api.setSkillEnabled('demo', 'claude', false)
    await writeFile(file, 'second')
    git(work, 'add', '.')
    git(work, 'commit', '-m', 'second')
    git(work, 'push', 'origin', 'main')
    const backup = await api.updateSkill('demo')
    expect(await readFile(join(backup, 'SKILL.md'), 'utf8')).toBe('first')
    await api.setSkillEnabled('demo', 'codex', true)
    expect(await readFile(join(home, '.codex', 'skills', 'demo', 'SKILL.md'), 'utf8')).toBe(
      'second'
    )
    await api.setSkillEnabled('demo', 'codex', false)
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], {
      cwd: work,
      input: '../outside',
      encoding: 'utf8'
    }).trim()
    git(work, 'update-index', '--add', '--cacheinfo', `120000,${blob},skills/demo/linked`)
    git(work, 'commit', '-m', 'add link')
    git(work, 'push', 'origin', 'main')
    await expect(api.updateSkill('demo')).rejects.toThrow('不安全')
    await api.setSkillEnabled('demo', 'codex', true)
    expect(await readFile(join(home, '.codex', 'skills', 'demo', 'SKILL.md'), 'utf8')).toBe(
      'second'
    )
  } finally {
    await runner.dispose?.()
  }
}, 60_000)
