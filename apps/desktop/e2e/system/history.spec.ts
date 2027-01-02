import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { addProjectViaApi, packageJson, test, expect, type DevhubWindow } from '../support/fixtures'

test('lists how earlier runs ended, and keeps them after a restart', async ({
  launchDevhub,
  createProject
}) => {
  const dir = await createProject('app', {
    'package.json': packageJson({
      check: 'node -e "setTimeout(() => process.exit(3), 1500)"',
      serve: 'node -e "setInterval(() => {}, 1000)"'
    })
  })
  const first = await launchDevhub()
  let { page } = first
  await addProjectViaApi(page, dir)

  const checkRow = page.locator('main li', { hasText: 'npm run check' })
  const serveRow = page.locator('main li', { hasText: 'npm run serve' })

  // Nothing yet.
  await page.getByRole('button', { name: 'check 的运行历史' }).click()
  const history = page.getByRole('dialog', { name: 'check 的运行历史' })
  await expect(history).toContainText('还没有结束过的运行')
  await page.keyboard.press('Escape')

  // A failing run, and a server the user stops.
  await page.getByRole('button', { name: '运行 check' }).click()
  await expect(checkRow.getByText('退出码 3')).toBeVisible()
  await page.getByRole('button', { name: '运行 serve' }).click()
  await page.getByRole('button', { name: '停止 serve' }).click()
  await expect(serveRow.getByText('已停止')).toBeVisible()

  await page.getByRole('button', { name: 'check 的运行历史' }).click()
  await expect(history.getByRole('listitem')).toHaveCount(1)
  await expect(history.getByRole('listitem')).toContainText(/今天 \d\d:\d\d/)
  await expect(history.getByRole('listitem')).toContainText('退出码 3')
  // Stays current while open: a run that ends meanwhile appears on top. (Opened once the run
  // is going: starting one focuses its terminal, which closes the popover.)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '运行 check' }).click()
  await expect(page.getByRole('button', { name: '停止 check' })).toBeVisible()
  await page.getByRole('button', { name: 'check 的运行历史' }).click()
  await expect(history.getByRole('listitem')).toHaveCount(1)
  await expect(history.getByRole('listitem')).toHaveCount(2)
  await page.keyboard.press('Escape')

  await first.app.close()
  page = (await launchDevhub()).page
  await page.getByRole('button', { name: 'serve 的运行历史' }).click()
  const serveHistory = page.getByRole('dialog', { name: 'serve 的运行历史' })
  await expect(serveHistory.getByRole('listitem')).toHaveCount(1)
  await expect(serveHistory.getByRole('listitem')).toContainText('已停止')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'check 的运行历史' }).click()
  await expect(
    page.getByRole('dialog', { name: 'check 的运行历史' }).getByRole('listitem')
  ).toHaveCount(2)
})

test('filters project run history by time range', async ({
  launchDevhub,
  createProject,
  workDir
}) => {
  const dir = await createProject('range-app', {
    'package.json': packageJson({ dev: 'node -e "process.exit(0)"' })
  })
  const first = await launchDevhub()
  await addProjectViaApi(first.page, dir)
  const projectId = await first.page.evaluate(async () => {
    const api = (window as unknown as DevhubWindow).devhub
    return (await api.listProjects())[0]!.id
  })
  await first.app.close()

  const now = Date.now()
  const hour = 60 * 60 * 1000
  const day = 24 * hour
  const userData = join(workDir, 'userdata')
  await mkdir(userData, { recursive: true })
  await writeFile(
    join(userData, 'run-history.json'),
    JSON.stringify({
      version: 1,
      records: [
        {
          runId: 'run-10d',
          projectId,
          scriptId: 'npm:dev',
          command: 'cmd-10d',
          startedAt: new Date(now - 10 * day).toISOString(),
          endedAt: new Date(now - 10 * day + 1000).toISOString(),
          status: 'finished',
          exitCode: 0,
          stopped: false
        },
        {
          runId: 'run-3d',
          projectId,
          scriptId: 'npm:dev',
          command: 'cmd-3d',
          startedAt: new Date(now - 3 * day).toISOString(),
          endedAt: new Date(now - 3 * day + 1000).toISOString(),
          status: 'finished',
          exitCode: 1,
          stopped: false
        },
        {
          runId: 'run-2h',
          projectId,
          scriptId: 'npm:dev',
          command: 'cmd-2h',
          startedAt: new Date(now - 2 * hour).toISOString(),
          endedAt: new Date(now - 2 * hour + 1000).toISOString(),
          status: 'finished',
          exitCode: 0,
          stopped: false
        }
      ]
    })
  )

  const { page } = await launchDevhub()
  await page.getByRole('button', { name: /^运行历史/ }).click()
  const rangeGroup = page.getByRole('group', { name: '按时间范围筛选' })
  const rows = page.locator('table tbody tr')

  await expect(rows).toHaveCount(3)
  await rangeGroup.getByRole('button', { name: '7 天' }).click()
  await expect(rows).toHaveCount(2)
  await expect(page.getByText('cmd-10d')).toBeHidden()
  await expect(page.getByText('cmd-3d')).toBeVisible()
  await expect(page.getByText('cmd-2h')).toBeVisible()

  await rangeGroup.getByRole('button', { name: '24h' }).click()
  await expect(rows).toHaveCount(1)
  await expect(page.getByText('cmd-2h')).toBeVisible()

  await rangeGroup.getByRole('button', { name: '30 天' }).click()
  await expect(rows).toHaveCount(3)

  await rangeGroup.getByRole('button', { name: '全部' }).click()
  await expect(rows).toHaveCount(3)
})
