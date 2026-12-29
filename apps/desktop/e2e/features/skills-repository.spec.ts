import { execFileSync, spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { expect, test } from '../support/fixtures'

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

test('installs and updates a repository Skill through the desktop', async ({
  workDir,
  launchDevhub
}) => {
  const work = join(workDir, 'repo')
  await mkdir(work)
  git(workDir, 'init', '--bare', '--initial-branch=main', 'remote.git')
  git(work, 'init', '--initial-branch=main')
  git(work, 'config', 'user.name', 'Test')
  git(work, 'config', 'user.email', 'test@example.com')
  await mkdir(join(work, 'skills', 'demo'), { recursive: true })
  const file = join(work, 'skills', 'demo', 'SKILL.md')
  await writeFile(file, 'version one')
  git(work, 'add', '.')
  git(work, 'commit', '-m', 'first')
  git(work, 'remote', 'add', 'origin', join(workDir, 'remote.git'))
  git(work, 'push', 'origin', 'main')
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const child = spawn('git', ['http-backend'], {
      env: {
        ...process.env,
        GIT_PROJECT_ROOT: workDir,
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
      const data = Buffer.concat(chunks)
      const end = data.indexOf('\r\n\r\n')
      if (end < 0) {
        res.writeHead(500)
        res.end()
        return
      }
      for (const header of data.subarray(0, end).toString().split('\r\n')) {
        const split = header.indexOf(':')
        if (split < 0) continue
        const key = header.slice(0, split)
        const value = header.slice(split + 1).trim()
        if (key.toLowerCase() === 'status') res.statusCode = Number(value.split(' ')[0])
        else res.setHeader(key, value)
      }
      res.end(data.subarray(end + 4))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No test port')
    const homeDir = join(workDir, 'home')
    const { page } = await launchDevhub({ homeDir })
    await page.getByRole('button', { name: 'Skills', exact: true }).click()
    await page.getByLabel('Skill 名称').fill('demo')
    await page.getByLabel('Skill 仓库地址').fill(`http://127.0.0.1:${address.port}/remote.git`)
    await page.getByLabel('Skill 仓库路径').fill('skills/demo')
    await page.getByRole('button', { name: '安装 Skill' }).click()
    await expect(page.getByText('已从仓库安装 Skill')).toBeVisible()
    const row = page.getByRole('row').filter({ hasText: 'demo' })
    const toggle = row.getByRole('checkbox', { name: 'demo Codex' })
    await toggle.click()
    await expect(toggle).toBeChecked()
    const installed = join(homeDir, '.codex', 'skills', 'demo', 'SKILL.md')
    expect(await readFile(installed, 'utf8')).toBe('version one')
    await toggle.click()
    await expect(toggle).not.toBeChecked()
    await writeFile(file, 'version two')
    git(work, 'add', '.')
    git(work, 'commit', '-m', 'second')
    git(work, 'push', 'origin', 'main')
    page.once('dialog', (dialog) => void dialog.accept())
    await row.getByRole('button', { name: '更新' }).click()
    await expect(page.getByText('更新前', { exact: false })).toBeVisible()
    await toggle.click()
    await expect(toggle).toBeChecked()
    expect(await readFile(installed, 'utf8')).toBe('version two')
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
