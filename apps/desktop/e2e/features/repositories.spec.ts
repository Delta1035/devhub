import { execFile } from 'child_process'
import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { promisify } from 'util'
import type { RepositoryView } from '@devhub/shared'
import {
  addProjectViaApi,
  expect,
  packageJson,
  stubFolderPicker,
  test,
  type DevhubWindow
} from '../support/fixtures'

const exec = promisify(execFile)
const createdAt = '2026-11-01T00:00:00.000Z'
const updatedAt = '2026-11-27T00:00:00.000Z'

const connection = {
  id: 'connection-1',
  provider: 'github',
  baseUrl: 'https://github.com',
  accountLogin: 'delta',
  accountName: 'Delta',
  capabilities: {
    repositories: true,
    issues: true,
    pullRequests: true,
    mergeRequests: false,
    pipelines: false,
    clone: true
  },
  createdAt,
  lastSyncedAt: updatedAt
}

const repository = (overrides: Partial<RepositoryView> = {}): RepositoryView => ({
  id: 'repository-1',
  connectionId: connection.id,
  provider: 'github',
  remoteId: '1001',
  namespace: 'delta',
  name: 'fixture-repo',
  fullName: 'delta/fixture-repo',
  description: 'Repository manager E2E fixture',
  url: 'https://github.com/delta/fixture-repo',
  httpsCloneUrl: 'https://github.com/delta/fixture-repo.git',
  sshCloneUrl: 'git@github.com:delta/fixture-repo.git',
  defaultBranch: 'main',
  private: false,
  archived: false,
  language: 'TypeScript',
  updatedAt,
  binding: null,
  project: null,
  ...overrides
})

async function seedRepository(workDir: string, view: RepositoryView): Promise<void> {
  const userData = join(workDir, 'userdata')
  await mkdir(userData, { recursive: true })
  await writeFile(
    join(userData, 'repositories.json'),
    JSON.stringify(
      {
        version: 1,
        connections: [connection],
        repositories: [
          {
            id: view.id,
            connectionId: view.connectionId,
            provider: view.provider,
            remoteId: view.remoteId,
            namespace: view.namespace,
            name: view.name,
            fullName: view.fullName,
            description: view.description,
            url: view.url,
            httpsCloneUrl: view.httpsCloneUrl,
            sshCloneUrl: view.sshCloneUrl,
            defaultBranch: view.defaultBranch,
            private: view.private,
            archived: view.archived,
            language: view.language,
            updatedAt: view.updatedAt
          }
        ],
        bindings: [],
        workItems: [
          {
            id: 'work-1',
            connectionId: connection.id,
            repositoryId: view.id,
            repositoryFullName: view.fullName,
            remoteId: '2001',
            number: 7,
            kind: 'issue',
            reason: 'assigned',
            state: 'open',
            title: 'Repository manager follow-up',
            url: `${view.url}/issues/7`,
            author: 'delta',
            createdAt,
            updatedAt
          }
        ],
        pipelines: []
      },
      null,
      2
    )
  )
}

test('shows empty states when no repository account has been connected', async ({
  launchDevhub
}) => {
  const { page } = await launchDevhub()

  await page
    .getByRole('navigation', { name: '功能导航' })
    .getByRole('button', { name: '仓库', exact: true })
    .click()

  await expect(page.getByRole('heading', { name: '仓库管理器' })).toBeVisible()
  await expect(page.getByRole('region', { name: '账号连接' })).toContainText(
    '连接 GitHub、Gitee、GitLab 或自建 Gogs / Gitea 实例后'
  )
  await expect(page.getByRole('region', { name: '仓库列表' })).toContainText('连接账号后显示仓库')
  await expect(page.getByRole('region', { name: '仓库详情' })).toContainText('连接账号后查看仓库')
  await expect(page.getByText('正在加载仓库详情…')).toHaveCount(0)
})

test('opens a bound repository and starts its project script', async ({
  launchDevhub,
  createProject,
  workDir
}) => {
  const view = repository()
  await seedRepository(workDir, view)
  const dir = await createProject('repository-app', {
    'package.json': packageJson({ dev: 'node tick.js' }),
    'tick.js': 'setInterval(() => {}, 1000)'
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, dir)

  const projectId = await page.evaluate((path) => {
    return (window as unknown as DevhubWindow).devhub
      .listProjects()
      .then((projects) => projects.find((project) => project.path === path)?.id ?? '')
  }, dir)
  expect(projectId).not.toBe('')
  await page.evaluate(
    ({ repositoryId, id }) =>
      (window as unknown as DevhubWindow).devhub.bindRepository({
        repositoryId,
        projectId: id
      }),
    { repositoryId: view.id, id: projectId }
  )

  const navigation = page.getByRole('navigation', { name: '功能导航' })
  await navigation.getByRole('button', { name: '仓库', exact: true }).click()
  await expect(page.getByRole('heading', { name: '仓库管理器' })).toBeVisible()
  await page.getByRole('textbox', { name: '搜索仓库' }).fill('fixture')
  await page.getByRole('button', { name: /fixture-repo/ }).click()
  await expect(page.getByRole('heading', { name: view.fullName })).toBeVisible()
  await expect(page.getByText('Repository manager follow-up')).toBeVisible()
  await expect(page.getByText('repository-app', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: '启动 dev', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'repository-app', exact: true })).toBeVisible()
  await navigation.getByRole('button', { name: '运行中', exact: true }).click()
  await expect(
    page.getByRole('button', { name: '查看运行中的 repository-app · dev' })
  ).toBeVisible()
})

test('clones a repository into a registered local project', async ({
  launchDevhub,
  createProject,
  workDir
}) => {
  const source = await createProject('clone-source', {
    'package.json': packageJson({ dev: 'node tick.js' }),
    'tick.js': 'setInterval(() => {}, 1000)'
  })
  await exec('git', ['init'], { cwd: source })
  await exec('git', ['config', 'user.email', 'e2e@example.com'], { cwd: source })
  await exec('git', ['config', 'user.name', 'DevHub E2E'], { cwd: source })
  await exec('git', ['add', '.'], { cwd: source })
  await exec('git', ['commit', '-m', 'fixture'], { cwd: source })

  const view = repository({
    name: 'clone-source',
    fullName: 'delta/clone-source',
    url: 'https://github.com/delta/clone-source',
    httpsCloneUrl: source,
    sshCloneUrl: source
  })
  await seedRepository(workDir, view)
  const parent = join(workDir, 'clones')
  const { app, page } = await launchDevhub()
  await stubFolderPicker(app, parent)

  await page
    .getByRole('navigation', { name: '功能导航' })
    .getByRole('button', { name: '仓库' })
    .click()
  await page.getByRole('button', { name: /clone-source/ }).click()
  await page.getByRole('button', { name: '克隆到本地' }).click()
  const dialog = page.getByRole('dialog', { name: '克隆仓库' })
  await dialog.getByRole('button', { name: '选择目录' }).click()
  await dialog.getByRole('combobox', { name: '克隆协议' }).selectOption('ssh')
  await dialog.getByRole('button', { name: '开始克隆' }).click()

  await expect(page.getByText('克隆完成，已注册本地项目')).toBeVisible()
  await expect(
    page.getByRole('region', { name: '仓库详情' }).getByText('clone-source', { exact: true })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '解绑' })).toBeVisible()
})

test('shows platform hints and keeps error toasts above the dialog overlay', async ({
  launchDevhub,
  workDir
}) => {
  await seedRepository(workDir, repository())
  const { page } = await launchDevhub()

  await page
    .getByRole('navigation', { name: '功能导航' })
    .getByRole('button', { name: '仓库' })
    .click()
  await page.getByRole('button', { name: '连接账号' }).click()
  const dialog = page.getByRole('dialog', { name: '连接仓库账号' })
  await dialog.getByRole('combobox', { name: '服务商' }).selectOption('github')
  await expect(dialog.getByText('如何连接 GitHub')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '连接说明' })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '创建令牌' })).toBeVisible()

  await dialog.locator('#repository-token').fill('bad-token')
  await dialog.getByRole('button', { name: '连接', exact: true }).click()
  // A bad PAT fails against GitHub and fires an error toast while the dialog stays open.
  const toaster = page.locator('[data-slot="toaster"]')
  await expect(toaster.locator(':scope > div').first()).toBeVisible({ timeout: 20000 })

  const toastAboveOverlay = await page.evaluate(() => {
    const toaster = document.querySelector<HTMLElement>('[data-slot="toaster"]')
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')
    const toast = toaster?.firstElementChild?.getBoundingClientRect()
    if (!toaster || !overlay || !toast) return false
    const top = document.elementFromPoint(
      toast.left + toast.width / 2,
      toast.top + toast.height / 2
    )
    return (
      Number(getComputedStyle(toaster).zIndex) > Number(getComputedStyle(overlay).zIndex) &&
      Boolean(top && toaster.contains(top))
    )
  })
  expect(toastAboveOverlay).toBe(true)
})

test('keeps a long project path inside the bind dialog', async ({
  launchDevhub,
  createProject,
  workDir
}) => {
  const longName = `deep-${'path-segment-'.repeat(9)}project`
  const projectDir = await createProject(longName, { 'package.json': packageJson({}) })
  await seedRepository(workDir, repository())
  const { page } = await launchDevhub()
  await addProjectViaApi(page, projectDir)

  await page
    .getByRole('navigation', { name: '功能导航' })
    .getByRole('button', { name: '仓库' })
    .click()
  await page.getByRole('button', { name: /fixture-repo/ }).click()
  await page.getByRole('button', { name: '绑定项目' }).click()

  const dialog = page.getByRole('dialog', { name: '绑定已有项目' })
  const selectFits = await dialog.evaluate((element) => {
    const select = element.querySelector('select')
    if (!select) return false
    const dialogBox = element.getBoundingClientRect()
    const selectBox = select.getBoundingClientRect()
    return selectBox.left >= dialogBox.left - 1 && selectBox.right <= dialogBox.right + 1
  })
  expect(selectFits).toBe(true)
  await dialog.getByRole('button', { name: '确认绑定' }).click()
  await expect(page.getByRole('button', { name: '解绑' })).toBeVisible()
})
