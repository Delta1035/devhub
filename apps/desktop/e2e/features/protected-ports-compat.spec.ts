import { test, expect, type DevhubWindow } from '../support/fixtures'

test('an older main process cannot falsely report that protection was enabled', async ({
  launchDevhub
}) => {
  const { app, page } = await launchDevhub()
  const settings = await page.evaluate(() =>
    (window as unknown as DevhubWindow).devhub.getSettings()
  )
  // Simulate an older main process at the real IPC boundary; the preload and page stay unchanged.
  await app.evaluate(({ ipcMain }, value) => {
    const oldSettings = { ...value }
    Reflect.deleteProperty(oldSettings, 'protectedPorts')
    ipcMain.removeHandler('devhub:getSettings')
    ipcMain.handle('devhub:getSettings', () => ({ ok: true, value: oldSettings }))
  }, settings)
  await page.reload()
  await page.getByRole('button', { name: '端口占用', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('当前主进程尚未加载端口保护')
  await expect(page.getByRole('button', { name: '添加保护' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /结束已选进程/ })).toBeDisabled()
})
