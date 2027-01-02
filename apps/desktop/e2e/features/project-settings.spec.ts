import { readFile } from 'fs/promises'
import { join } from 'path'
import type { Page } from '@playwright/test'
import { addProjectViaApi, packageJson, test, expect, type DevhubWindow } from '../support/fixtures'

const configPath = (dir: string): string => join(dir, '.devhub.yaml')
const readConfig = (dir: string): Promise<string> => readFile(configPath(dir), 'utf8')

/** The project settings of the selected project; `section` is one of its navigation entries. */
const openSettings = async (page: Page, section: string): Promise<void> => {
  const main = page.locator('main')
  await main.getByRole('button', { name: '项目设置' }).click()
  await main.getByRole('button', { name: section, exact: true }).click()
}

const saveGroup = (page: Page, input: Parameters<DevhubWindow['devhub']['saveGroup']>[0]) =>
  page.evaluate((group) => (window as unknown as DevhubWindow).devhub.saveGroup(group), input)

test('edits .devhub.yaml in project settings and saves it to the project', async ({
  launchDevhub,
  createProject
}) => {
  const dir = await createProject('settings-web', {
    'package.json': packageJson({ dev: 'node -v' })
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, dir)

  await openSettings(page, '自定义脚本')
  const editor = page.getByLabel('.devhub.yaml 内容')
  // A project without a config file starts from an empty one, not from a sample.
  await expect(editor).toHaveValue('')
  await expect(page.getByRole('status').filter({ hasText: '配置有效' })).toBeVisible()

  await editor.fill('scripts:\n  hello:\n    command: node -e "console.log(1+1)"\n')
  await expect(
    page.getByRole('status').filter({ hasText: '配置有效 · 1 个自定义脚本' })
  ).toBeVisible()
  await page.getByRole('button', { name: '保存设置' }).click()
  await expect.poll(() => readConfig(dir)).toContain('command: node -e "console.log(1+1)"')

  // The saved file is what the script list is built from.
  await page.locator('main').getByRole('button', { name: /^脚本/ }).click()
  await expect(page.getByRole('button', { name: '运行 hello' })).toBeVisible()

  // Invalid text is reported and cannot be saved.
  await openSettings(page, '自定义脚本')
  await editor.fill('scripts: [')
  await expect(page.getByRole('status').filter({ hasText: '不是有效的 YAML' })).toBeVisible()
  await expect(page.getByRole('button', { name: '保存设置' })).toBeDisabled()
  expect(await readConfig(dir)).toContain('hello')
})

test('start behaviour follows the settings until the project overrides them', async ({
  launchDevhub,
  createProject
}) => {
  const dir = await createProject('settings-start', {
    'package.json': packageJson({ dev: 'node -v' })
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, dir)
  const checkSwitch = page.getByRole('switch', { name: '启动前检查端口占用' })

  await openSettings(page, '启动行为')
  await expect(checkSwitch).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('跟随设置')).toHaveCount(2)

  // The machine-wide setting decides for a project that wrote nothing of its own.
  await page.locator('header').getByRole('button', { name: '设置' }).click()
  await page
    .getByRole('radiogroup', { name: '启动前检查端口' })
    .getByRole('radio', { name: '跳过' })
    .click()
  await page.getByRole('button', { name: '返回' }).click()
  await openSettings(page, '启动行为')
  await expect(checkSwitch).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByText('跟随设置')).toHaveCount(2)

  // A change here is written to the config file and wins over the setting.
  await checkSwitch.click()
  await expect.poll(() => readConfig(dir)).toContain('checkPorts: true')
  await page.getByRole('button', { name: '停止后重新启动' }).click()
  await expect.poll(() => readConfig(dir)).toContain('duplicate: restart')
  await expect(page.getByText('本项目覆盖')).toHaveCount(2)

  // Following the setting again removes the override instead of writing the current value.
  await page.getByRole('button', { name: '启动前检查端口占用恢复跟随设置' }).click()
  await expect.poll(() => readConfig(dir)).not.toContain('checkPorts')
  await expect(page.getByText('本项目覆盖')).toHaveCount(1)
  await page.getByRole('button', { name: '脚本已在运行时再次启动恢复跟随设置' }).click()
  await expect.poll(() => readConfig(dir)).not.toContain('duplicate')

  await page.reload()
  await openSettings(page, '启动行为')
  await expect(checkSwitch).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('button', { name: '提示已在运行' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
})

test('project environment variables reach the scripts that are started', async ({
  launchDevhub,
  createProject
}) => {
  const dir = await createProject('settings-env', {
    'package.json': packageJson({ dev: 'node -e "console.log(process.env.FROM_SETTINGS)"' })
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, dir)

  await openSettings(page, '环境变量')
  await page.getByLabel('新变量名').fill('FROM_SETTINGS')
  await page.getByLabel('新变量值').fill('injected')
  await page
    .getByRole('region', { name: '项目内容' })
    .getByRole('button', { name: '添加', exact: true })
    .click()
  await expect(page.getByRole('code').filter({ hasText: 'injected' })).toBeVisible()
  await expect.poll(() => readConfig(dir)).toContain('FROM_SETTINGS: injected')

  await page.locator('main').getByRole('button', { name: /^脚本/ }).click()
  await page.getByRole('button', { name: '运行 dev' }).click()
  await page.getByRole('button', { name: '查看 dev 终端' }).click()
  await expect(page.locator('.xterm-rows')).toContainText('injected')
})

test('the tasks tab of a project starts its batch tasks and opens them in the batch workspace', async ({
  launchDevhub,
  createProject
}) => {
  const dir = await createProject('settings-tasks', {
    'package.json': packageJson({ dev: 'node -v' })
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, dir)
  const project = await page.evaluate(async () => {
    const api = (window as unknown as DevhubWindow).devhub
    return (await api.listProjects()).find((candidate) => candidate.name === 'settings-tasks')
  })
  await saveGroup(page, {
    name: 'e2e-settings-group',
    mode: 'parallel',
    steps: [
      {
        projectId: project?.id ?? '',
        scriptId: 'npm:dev',
        executionKind: 'oneShot',
        continueWhen: { type: 'exit', timeoutSeconds: 60 }
      }
    ]
  })
  await page.reload()

  await page.locator('main').getByRole('button', { name: /^任务/ }).click()
  const row = page.getByTestId('project-group-row').filter({ hasText: 'e2e-settings-group' })
  await expect(row).toContainText('共 1 个步骤 · dev')
  await row.getByRole('button', { name: '启动 e2e-settings-group' }).click()
  await expect(row.getByRole('status')).toContainText(/运行中|启动中|上次运行：已完成/)

  await row.getByRole('button', { name: '在任务中心打开' }).click()
  await expect(page.getByRole('region', { name: '批量任务' })).toBeVisible()
})
