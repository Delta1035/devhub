import type { Locator, Page } from '@playwright/test'
import { addProjectViaApi, packageJson, test, expect } from '../support/fixtures'

const OUTPUT_PLACEHOLDER = '任务启动后，各步骤的输出状态将在此处实时汇聚'

/** Switches the feature navigation to the batch workspace. */
const openGroups = async (page: Page) => {
  await page.getByRole('button', { name: '批量', exact: true }).click()
  return page.getByRole('region', { name: '批量任务' })
}

/** Creates a serial task with one one-shot step through the editor. */
const createGroup = async (page: Page, groups: Locator, name: string) => {
  await groups.getByRole('button', { name: '新建', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('名称').fill(name)
  await dialog.getByRole('button', { name: /^串行/ }).click()
  await page.getByLabel('第 1 步的项目').selectOption({ label: 'api' })
  await page.getByLabel('第 1 步的脚本').selectOption({ label: 'serve · npm' })
  await page.getByLabel('第 1 步的任务类型').selectOption({ label: '一次性任务' })
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(dialog).toBeHidden()
}

test('the task output panel collapses, and fills the detail area on request', async ({
  launchDevhub,
  createProject
}) => {
  const api = await createProject('api', {
    'package.json': packageJson({ serve: 'node server.js' }),
    'server.js': 'setInterval(() => {}, 1000)'
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, api)

  const groups = await openGroups(page)
  await createGroup(page, groups, 'alpha')
  await createGroup(page, groups, 'beta')

  const alpha = page.getByRole('region', { name: '任务运行 alpha' })
  await expect(alpha.getByText(OUTPUT_PLACEHOLDER)).toBeVisible()

  // Collapsing keeps the title bar; the preference follows the reader to other tasks.
  await alpha.getByRole('button', { name: '收起任务输出' }).click()
  await expect(alpha.getByText(OUTPUT_PLACEHOLDER)).toHaveCount(0)
  await groups
    .getByRole('listitem', { name: '批量任务 beta' })
    .getByRole('button', { name: '查看 beta' })
    .click()
  const beta = page.getByRole('region', { name: '任务运行 beta' })
  await beta.getByRole('button', { name: '展开任务输出' }).click()
  await expect(beta.getByText(OUTPUT_PLACEHOLDER)).toBeVisible()

  // Full screen hands the whole detail area to the output; restoring brings the task back.
  await beta.getByRole('button', { name: '全屏显示任务输出' }).click()
  await expect(beta.getByRole('button', { name: '执行', exact: true })).toBeHidden()
  await expect(beta.getByText(OUTPUT_PLACEHOLDER)).toBeVisible()
  const panel = await beta.locator('[data-theme-surface="group-output"]').boundingBox()
  const detail = await beta.boundingBox()
  expect(panel?.height).toBeGreaterThan((detail?.height ?? 0) - 40)
  await beta.getByRole('button', { name: '还原任务输出' }).click()
  await expect(beta.getByRole('button', { name: '执行', exact: true })).toBeVisible()
  await expect(beta.getByRole('button', { name: '收起任务输出' })).toBeVisible()
})
