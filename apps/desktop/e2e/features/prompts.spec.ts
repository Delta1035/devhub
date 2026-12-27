import { expect, test, type DevhubWindow } from '../support/fixtures'

test('edits, previews, searches and renders a prompt in the desktop app', async ({
  launchDevhub
}) => {
  const { app, page } = await launchDevhub()
  await page.getByRole('button', { name: '提示词', exact: true }).click()
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await page.getByLabel('标题', { exact: true }).fill('Review component')
  await page.getByLabel('类型', { exact: true }).fill('review')
  await page.getByLabel('编辑标签').fill('react, frontend')
  await page.getByLabel('Markdown 正文').fill('# Review\n\n{{code}}\n\n<script>bad()</script>')
  await page.getByRole('button', { name: '添加变量' }).click()
  await page.getByLabel('变量 1 名称').fill('code')
  await page.getByLabel('变量 1 标签').fill('代码')
  await page.getByLabel('变量 1 默认值').fill('default')
  await page.getByLabel('填写变量 code').fill('hello world')
  await expect(
    page.getByLabel('Markdown 预览').getByRole('heading', { name: 'Review' })
  ).toBeVisible()
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('Review component', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: '复制', exact: true }).click()
  await expect
    .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
    .toContain('hello world')
  await page.getByLabel('搜索提示词').fill('frontend')
  await expect(page.getByText('Review component', { exact: true }).first()).toBeVisible()
  await page.getByLabel('搜索提示词').fill('missing')
  await expect(page.getByText('没有匹配的提示词，试试调整筛选或新建。')).toBeVisible()
  await page.getByLabel('搜索提示词').fill('')
  await page.getByLabel('标题', { exact: true }).fill('Unsaved draft')
  await page.evaluate(async () => {
    const api = (window as unknown as DevhubWindow).devhub
    const [row] = await api.listPrompts()
    await api.savePrompt({ ...row!.document, title: 'Newer version' })
  })
  await expect(page.getByText(/提示词已在本机或同步后发生变化/)).toBeVisible()
  await expect(page.getByRole('button', { name: '保存', exact: true })).toBeDisabled()
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: '放弃草稿并加载最新' }).click()
  await expect(page.getByLabel('标题', { exact: true })).toHaveValue('Newer version')
})

test('uses a layered prompt list and editor on narrow screens', async ({ launchDevhub }) => {
  const { page } = await launchDevhub()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '打开导航' }).click()
  await page.getByRole('button', { name: '提示词', exact: true }).click()
  await page.getByRole('button', { name: '新建', exact: true }).click()
  await expect(page.getByLabel('标题', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '返回列表' }).click()
  await expect(page.getByLabel('搜索提示词')).toBeVisible()
  await page.getByText('未命名提示词').click()
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: '删除提示词' }).click()
  await expect(page.getByLabel('搜索提示词')).toBeVisible()
})

test('configures an SSH prompt vault without starting synchronization', async ({
  launchDevhub
}) => {
  const { page } = await launchDevhub()
  await page.getByRole('button', { name: '提示词', exact: true }).click()
  await page.getByRole('button', { name: '同步设置' }).click()
  await page.getByLabel('提示词 Git 认证方式').selectOption('ssh')
  await page.getByLabel('提示词 Git 远端地址').fill('git@example.com:team/private.git')
  await page.getByRole('button', { name: '保存同步设置' }).click()
  await expect(page.getByRole('status').filter({ hasText: '可能有本地修改' })).toBeVisible()
})
