import { addProjectViaApi, packageJson, test, expect, type DevhubWindow } from '../support/fixtures'

const openSettings = async (page: import('@playwright/test').Page) => {
  await page.locator('header').getByRole('button', { name: '设置' }).click()
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible()
  await page.locator('header').getByRole('button', { name: '设置' }).click()
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible()
}

test('settings apply at once and survive a restart', async ({ launchDevhub, createProject }) => {
  const dir = await createProject('app', { 'package.json': packageJson({ dev: 'node -v' }) })
  const first = await launchDevhub()
  const { app } = first
  let { page } = first
  await addProjectViaApi(page, dir)
  await openSettings(page)

  // Mode: a fixed choice overrides the OS and swaps background tokens.
  const background = () =>
    page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor)
  await page.getByRole('radio', { name: '浅色' }).click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  const lightBg = await background()

  // Embedded code and terminal surfaces must follow the selected light palette too.
  await page.getByRole('button', { name: '返回' }).click()
  await page.getByRole('button', { name: '项目设置', exact: true }).click()
  await expect(page.locator('[data-theme-surface="code-editor"]')).toHaveCSS(
    'background-color',
    'rgb(251, 251, 251)'
  )
  await page.getByRole('button', { name: '端口与健康检查' }).click()
  await expect(page.locator('[data-theme-surface="code-sample"]')).toHaveCSS(
    'background-color',
    'rgb(251, 251, 251)'
  )

  await page.getByRole('button', { name: '终端', exact: true }).click()
  await page.getByRole('button', { name: '新建终端' }).click()
  await expect(page.locator('[data-terminal-run] > div')).toHaveCSS(
    'background-color',
    'rgb(251, 251, 251)'
  )
  await page.getByRole('button', { name: '在终端中查找' }).click()
  await expect(page.locator('[data-theme-surface="terminal-search-bar"]')).toHaveCSS(
    'background-color',
    'rgb(248, 250, 252)'
  )
  await page.getByRole('button', { name: '关闭 终端 1' }).click()
  await openSettings(page)

  await page.getByRole('radio', { name: '深色' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect.poll(background).not.toBe(lightBg)

  // Default shell: pick the last detected one (PowerShell / cmd on Windows, sh… on Linux).
  const shellSelect = page.getByLabel('默认 shell')
  const options = await shellSelect
    .locator('option')
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLOptionElement).value).filter(Boolean))
  const chosen = options.at(-1)!
  await shellSelect.selectOption(chosen)

  await page.getByLabel('字号').fill('18')
  await page.getByLabel('字号').press('Enter')
  await page.getByLabel('停止等待时间').fill('9')
  await page.getByLabel('停止等待时间').press('Enter')
  // The start behaviour defaults live here and are what a project without overrides follows.
  await page
    .getByRole('radiogroup', { name: '启动前检查端口' })
    .getByRole('radio', { name: '跳过' })
    .click()
  await page
    .getByRole('radiogroup', { name: '脚本已在运行时再次启动' })
    .getByRole('radio', { name: '沿用' })
    .click()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as DevhubWindow).devhub.getSettings()))
    .toMatchObject({
      defaultShell: chosen,
      stopGraceSeconds: 9,
      checkPortsOnStart: false,
      duplicateRunPolicy: 'reuse'
    })

  // Back to the project: "+" now opens the chosen shell, at the chosen font size.
  await page.getByRole('button', { name: '返回' }).click()
  await page.getByRole('button', { name: /^终端/ }).click()
  await page.getByRole('button', { name: '新建终端' }).click()
  await expect
    .poll(async () =>
      (await page.evaluate(() => (window as unknown as DevhubWindow).devhub.listRuns())).map(
        (run) => run.kind === 'shell' && run.shellId
      )
    )
    .toEqual([chosen])
  await expect
    .poll(() =>
      page.locator('.xterm-rows').evaluate((rows) => parseFloat(getComputedStyle(rows).fontSize))
    )
    .toBe(18)

  await app.close()
  page = (await launchDevhub()).page
  const recovery = page.getByRole('dialog', { name: /恢复/ })
  await expect(recovery).toBeVisible()
  await recovery.getByRole('button', { name: '暂不恢复' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await openSettings(page)
  await expect(page.getByLabel('默认 shell')).toHaveValue(chosen)
  await expect(page.getByLabel('停止等待时间')).toHaveValue('9')
  await expect(page.getByLabel('字号')).toHaveValue('18')
  // Restarting keeps the start behaviour defaults, so projects follow the same values again.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as DevhubWindow).devhub.getSettings()))
    .toMatchObject({ checkPortsOnStart: false, duplicateRunPolicy: 'reuse' })
})

test('a chosen editor path is used, and can be reset to auto-detection', async ({
  launchDevhub
}) => {
  const { app, page } = await launchDevhub()
  await openSettings(page)
  // Any existing executable will do; the picker is the native dialog, stubbed here.
  const executable = await app.evaluate(({ dialog }) => {
    Object.assign(dialog, {
      showOpenDialog: async () => ({ canceled: false, filePaths: [process.execPath] })
    })
    return process.execPath
  })

  const editors = page.getByRole('region', { name: '编辑器' })
  await editors.getByRole('button', { name: '选择 IntelliJ IDEA 的路径' }).click()
  await expect(editors).toContainText(`手动指定：${executable}`)

  await editors.getByRole('button', { name: 'IntelliJ IDEA 恢复自动检测' }).click()
  await expect(editors).not.toContainText(`手动指定：${executable}`)
})

test('"quit on close" ends DevHub when the window is closed', async ({ launchDevhub }) => {
  const { app, page } = await launchDevhub()
  await openSettings(page)
  await page.getByRole('radio', { name: '退出' }).click()
  await expect(page.getByText('退出 DevHub，并停止所有脚本和终端')).toBeVisible()

  const exited = new Promise<void>((resolve) => app.process().once('exit', () => resolve()))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
  await expect(exited).resolves.toBeUndefined()
})

test('a custom shell can be added and opened from the terminal menu', async ({
  launchDevhub,
  createProject
}) => {
  const dir = await createProject('app', { 'package.json': packageJson({ dev: 'node -v' }) })
  const { app, page } = await launchDevhub()
  await addProjectViaApi(page, dir)
  await openSettings(page)

  // Node's REPL stands in for any interactive program; the picker returns its path.
  const nodePath = process.execPath
  await app.evaluate(({ dialog }, picked) => {
    Object.assign(dialog, {
      showOpenDialog: async () => ({ canceled: false, filePaths: [picked] })
    })
  }, nodePath)
  const section = page.getByRole('region', { name: '自定义 shell' })
  await section.getByRole('button', { name: '添加' }).click()
  await section.getByLabel('名称').fill('Node REPL')
  await section.getByRole('button', { name: '选择…' }).click()
  await expect(section.getByLabel('程序路径')).toHaveValue(nodePath)
  await section.getByLabel('参数').fill('-i')
  await section.getByRole('button', { name: '保存' }).click()
  await expect(section.getByRole('button', { name: '保存' })).toBeHidden()

  await page.getByRole('button', { name: '返回' }).click()
  await page.getByRole('button', { name: /^终端/ }).click()
  await page.getByRole('button', { name: '选择终端类型' }).click()
  await page.getByRole('menuitem', { name: 'Node REPL' }).click()
  await expect(page.getByRole('button', { name: '终端 1', exact: true }).last()).toBeVisible()
  await expect(page.locator('.xterm-rows')).toContainText('>')
  await page.locator('.xterm').click()
  await page.keyboard.type('6*7')
  await page.keyboard.press('Enter')
  await expect(page.locator('.xterm-rows')).toContainText('42')
})

test('a development build says it does not check for updates', async ({ launchDevhub }) => {
  const { page } = await launchDevhub()
  await openSettings(page)
  const updates = page.getByRole('region', { name: '关于与更新' })
  await expect(updates.getByRole('status')).toHaveText('开发版本不检查更新')
  await expect(updates.getByRole('button', { name: '检查更新' })).toBeHidden()
})
