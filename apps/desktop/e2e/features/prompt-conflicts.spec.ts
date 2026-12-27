import { execFileSync, spawnSync } from 'node:child_process'
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '../support/fixtures'

function git(cwd: string, args: string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'protocol.file.allow=always',
      '-c',
      'user.name=DevHub Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args
    ],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  )
}

test('shows retained conflict versions and archives them without overwriting local data', async ({
  workDir,
  launchDevhub
}) => {
  const dataDir = join(workDir, 'userdata')
  const root = join(dataDir, 'prompt-vault')
  const stage = join(dataDir, 'prompt-vault.next')
  const remote = join(workDir, 'remote.git')
  const peer = join(workDir, 'peer')
  await mkdir(join(root, 'prompts'), { recursive: true })
  await mkdir(peer)
  execFileSync('git', ['init', '--bare', '--initial-branch=main', remote], {
    stdio: 'ignore',
    windowsHide: true
  })
  git(root, ['init', '--initial-branch=devhub'])
  await writeFile(join(root, 'devhub-prompts.yaml'), 'schemaVersion: 1\n')
  const file = join(root, 'prompts', 'review.md')
  const document = (body: string): string =>
    `---\nschemaVersion: 1\nid: 018f4f31-0cb2-7e8d-a2bb-5fc441834f71\ntitle: Review\ntype: review\ntags: []\nscope: { kind: global }\nvariables: []\nfavorite: false\ncreatedAt: '2026-12-26T10:00:00.000Z'\nupdatedAt: '2026-12-26T10:00:00.000Z'\n---\n${body}`
  await writeFile(file, document('base'))
  git(root, ['add', '-A'])
  git(root, ['commit', '-m', 'base'])
  git(root, ['push', '--', remote, 'HEAD:refs/heads/main'])
  git(peer, ['init', '--initial-branch=devhub'])
  git(peer, ['fetch', '--', remote, 'refs/heads/main'])
  git(peer, ['checkout', '-B', 'devhub', 'FETCH_HEAD'])
  await writeFile(join(peer, 'prompts', 'review.md'), document('remote change'))
  git(peer, ['add', '-A'])
  git(peer, ['commit', '-m', 'remote'])
  git(peer, ['push', '--', remote, 'HEAD:refs/heads/main'])
  await writeFile(file, document('local change'))
  git(root, ['add', '-A'])
  git(root, ['commit', '-m', 'local'])
  await cp(root, stage, { recursive: true })
  git(stage, ['fetch', '--', remote, 'refs/heads/main'])
  const merge = spawnSync(
    'git',
    [
      '-c',
      'user.name=DevHub Test',
      '-c',
      'user.email=test@example.com',
      'merge',
      '--no-edit',
      '--no-ff',
      'FETCH_HEAD'
    ],
    { cwd: stage, encoding: 'utf8', windowsHide: true }
  )
  expect(merge.status).not.toBe(0)
  await writeFile(
    join(dataDir, 'prompt-sync-session.json'),
    JSON.stringify({ version: 1, phase: 'conflict' })
  )
  await writeFile(
    join(dataDir, 'prompt-sync.json'),
    JSON.stringify({ remoteUrl: 'git@example.com:team/vault.git', branch: 'main', auth: 'ssh' })
  )

  const { page } = await launchDevhub()
  await page.getByRole('button', { name: '提示词', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: '存在冲突' })).toBeVisible()
  await page.getByRole('button', { name: '处理冲突' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText(/local change/)).toBeVisible()
  await expect(dialog.getByText(/remote change/)).toBeVisible()
  await dialog.getByLabel('处理 prompts/review.md').selectOption('local')
  await dialog.getByRole('button', { name: '稍后处理' }).click()
  page.once('dialog', (confirmation) => void confirmation.accept())
  await page.getByRole('button', { name: '取消并保留副本' }).click()
  await expect(page.getByText(/冲突副本已保留/)).toBeVisible()
  expect(await readFile(file, 'utf8')).toContain('local change')
  expect((await readdir(dataDir)).some((name) => name.startsWith('prompt-vault-conflict-'))).toBe(
    true
  )
})
