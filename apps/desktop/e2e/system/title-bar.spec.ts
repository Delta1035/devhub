import { readFile } from 'fs/promises'
import { resolve } from 'path'
import { test, expect } from '../support/fixtures'

test('the title bar replaces the system frame and drives the window', async ({ launchDevhub }) => {
  test.skip(process.platform === 'darwin', 'macOS keeps its own traffic-light buttons')
  // This test asserts real window geometry, so it needs a visible window.
  const { app, page } = await launchDevhub({ headless: false })
  const windowState = () =>
    app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]!
      return {
        maximized: window.isMaximized(),
        minimized: window.isMinimized(),
        visible: window.isVisible()
      }
    })
  const titleBar = page.getByRole('banner')
  await expect(titleBar.getByRole('heading', { name: 'DevHub' })).toBeVisible()
  await expect(titleBar.getByText('开发环境')).toHaveCount(0)
  // The app's own version, not Electron's.
  const { version } = JSON.parse(
    await readFile(resolve(__dirname, '../../package.json'), 'utf8')
  ) as {
    version: string
  }
  await expect(titleBar).toContainText(`v${version}`)

  // xvfb on Linux CI has no window manager, so maximize / minimize never take effect there;
  // a real Linux desktop runs them.
  if (!(process.platform === 'linux' && process.env.CI)) {
    await titleBar.getByRole('button', { name: '最大化' }).click()
    await expect.poll(windowState).toMatchObject({ maximized: true })
    await titleBar.getByRole('button', { name: '还原' }).click()
    await expect.poll(windowState).toMatchObject({ maximized: false })
    await expect(titleBar.getByRole('button', { name: '最大化' })).toBeVisible()

    await titleBar.getByRole('button', { name: '最小化' }).click()
    await expect.poll(windowState).toMatchObject({ minimized: true })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.restore())
  }

  // Default "keep in tray": closing only hides the window, DevHub keeps running.
  await titleBar.getByRole('button', { name: '关闭' }).click()
  await expect.poll(windowState).toMatchObject({ visible: false })
  expect(app.process().exitCode).toBeNull()
})

test('E2E windows are hidden by default and can opt into being visible', async ({
  launchDevhub
}) => {
  const headless = await launchDevhub()
  const headlessVisible = () =>
    headless.app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() ?? false
    )
  await expect.poll(headlessVisible).toBe(false)
  // The same userData lock only allows one instance at a time.
  await headless.app.close()

  const visible = await launchDevhub({ headless: false })
  const visibleVisible = () =>
    visible.app.evaluate(
      ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() ?? false
    )
  await expect.poll(visibleVisible).toBe(true)
})
