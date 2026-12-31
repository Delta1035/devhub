import { addProjectViaApi, packageJson } from '../support/fixtures'
import { hasExited, httpBody, test, expect } from '../support/port-fixtures'

test('a protected port does not prevent stopping a verified unrelated process', async ({
  launchDevhub,
  createProject,
  listener
}) => {
  test.skip(process.platform !== 'linux', 'verifies Linux socket ownership')
  const target = await listener('target')
  const protectedListener = await listener('protected')
  const dir = await createProject('unrelated-port', {
    'package.json': packageJson({}),
    '.devhub.yaml': `scripts:\n  web:\n    command: node server.js\n    port: ${target.port}\n`,
    'server.js': 'console.log("fixture")'
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, dir)
  await page.getByRole('button', { name: '端口占用', exact: true }).click()
  const panel = page.getByRole('region', { name: '受保护端口' })
  await panel.getByLabel('要保护的端口').fill(String(protectedListener.port))
  await panel.getByRole('button', { name: '添加保护' }).click()
  await expect(panel.getByRole('list', { name: '受保护端口列表' })).toContainText(
    String(protectedListener.port)
  )
  await page.getByRole('button', { name: `结束进程 PID ${target.pid}` }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确认结束' }).click()
  await expect(page.getByRole('status').filter({ hasText: '处理结果' })).toContainText(
    `PID ${target.pid}：已结束`
  )
  expect(hasExited(protectedListener)).toBe(false)
  expect(await httpBody(protectedListener.port)).toBe('protected')
})
