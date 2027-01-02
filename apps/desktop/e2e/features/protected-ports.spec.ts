import { spawn } from 'child_process'
import { once } from 'events'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { defaultSettings } from '@devhub/shared'
import {
  addProjectViaApi,
  freePort,
  packageJson,
  test,
  expect,
  type DevhubWindow
} from '../support/fixtures'

test('a protected second port prevents terminating the selected external process', async ({
  launchDevhub,
  createProject
}) => {
  test.skip(process.platform !== 'linux', 'verifies Linux socket ownership')
  const child = spawn(
    process.execPath,
    [
      '-e',
      `
    const net = require('net');
    const a = net.createServer(); const b = net.createServer();
    a.listen(0, '127.0.0.1', () => b.listen(0, '127.0.0.1', () => process.send({ a: a.address().port, b: b.address().port })));
  `
    ],
    { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
  )
  try {
    const [raw] = await once(child, 'message')
    const { a, b } = raw as { a: number; b: number }
    const dir = await createProject('protected-external', {
      'package.json': packageJson({}),
      '.devhub.yaml': `scripts:\n  web:\n    command: node server.js\n    port: ${a}\n`,
      'server.js': 'console.log("fixture")'
    })
    const { page } = await launchDevhub()
    await addProjectViaApi(page, dir)
    await page.getByRole('button', { name: '端口占用', exact: true }).click()
    const panel = page.getByRole('region', { name: '受保护端口' })
    await panel.getByLabel('要保护的端口').fill(String(b))
    await panel.getByRole('button', { name: '添加保护' }).click()
    await expect(panel.getByRole('list', { name: '受保护端口列表' })).toContainText(String(b))
    const row = page
      .getByRole('list', { name: 'TCP 监听端口' })
      .getByRole('listitem')
      .filter({ hasText: String(a) })
    await row.getByRole('button', { name: `结束进程 PID ${child.pid}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认结束' }).click()
    await expect(
      page.getByText(`PID ${child.pid} 占用受保护端口 ${b}`, { exact: false })
    ).toBeVisible()
    expect(child.exitCode).toBeNull()
    expect(child.signalCode).toBeNull()
    await panel.getByRole('button', { name: `取消保护端口 ${b}` }).click()
    await expect(panel.getByText('尚未设置受保护端口。')).toBeVisible()
    await expect(row.getByRole('button', { name: `结束进程 PID ${child.pid}` })).toBeEnabled()
    await row.getByRole('button', { name: `结束进程 PID ${child.pid}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认结束' }).click()
    await expect(page.getByRole('status').filter({ hasText: '处理结果' })).toContainText(
      `PID ${child.pid}：已结束`
    )
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGKILL')
      await exited
    }
  }
})

test('protected ports block direct managed-task stop and can be removed for retry', async ({
  launchDevhub,
  createProject
}) => {
  test.skip(process.platform !== 'linux', 'verifies Linux socket ownership')
  const port = await freePort()
  const dir = await createProject('protected-managed', {
    'package.json': packageJson({}),
    'server.js': `require('http').createServer((req, res) => res.end('ready')).listen(${port}, '127.0.0.1')`,
    '.devhub.yaml': `scripts:\n  managed:\n    command: node server.js\n    port: ${port}\n`
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, dir)
  await page.getByRole('button', { name: '运行 managed' }).click()
  await expect
    .poll(async () =>
      fetch(`http://127.0.0.1:${port}`)
        .then((r) => r.text())
        .catch(() => '')
    )
    .toBe('ready')
  await page.getByRole('button', { name: '端口占用', exact: true }).click()
  const panel = page.getByRole('region', { name: '受保护端口' })
  await panel.getByLabel('要保护的端口').fill(String(port))
  await panel.getByRole('button', { name: '添加保护' }).click()
  await expect(panel.getByRole('list', { name: '受保护端口列表' })).toContainText(String(port))
  const row = page
    .getByRole('list', { name: 'TCP 监听端口' })
    .getByRole('listitem')
    .filter({ hasText: String(port) })
  await expect(row.getByText('受保护', { exact: true })).toBeVisible()
  await expect(row.getByRole('button', { name: /结束进程 PID/ })).toBeDisabled()
  await page.getByRole('button', { name: '项目', exact: true }).click()
  await page.getByRole('button', { name: '停止 managed' }).click()
  await expect(page.getByText(`受保护端口 ${port}`, { exact: false })).toBeVisible()
  expect(await fetch(`http://127.0.0.1:${port}`).then((r) => r.text())).toBe('ready')
  const run = (
    await page.evaluate(() => (window as unknown as DevhubWindow).devhub.listRuns())
  ).find((item) => item.kind === 'script' && item.scriptId === 'custom:managed')
  const restartError = await page.evaluate(async (id) => {
    try {
      await (window as unknown as DevhubWindow).devhub.restartRun(id)
      return null
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }, run!.id)
  expect(restartError).toContain(`受保护端口 ${port}`)
  await page.getByRole('button', { name: '端口占用', exact: true }).click()
  await panel.getByRole('button', { name: `取消保护端口 ${port}` }).click()
  await expect(panel.getByText('尚未设置受保护端口。')).toBeVisible()
  await page.getByRole('button', { name: '项目', exact: true }).click()
  await page.getByRole('button', { name: '停止 managed' }).click()
  await expect
    .poll(() => page.evaluate(() => (window as unknown as DevhubWindow).devhub.listRuns()))
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scriptId: 'custom:managed', status: 'exited' })
      ])
    )
})

test('quitting keeps a protected managed listener alive until protection is removed', async ({
  launchDevhub,
  createProject
}) => {
  test.skip(process.platform !== 'linux', 'verifies Linux socket ownership')
  const port = await freePort()
  const dir = await createProject('protected-quit', {
    'package.json': packageJson({}),
    'server.js': `require('http').createServer((req, res) => res.end('ready')).listen(${port}, '127.0.0.1')`,
    '.devhub.yaml': `scripts:\n  managed:\n    command: node server.js\n    port: ${port}\n`
  })
  const { app, page } = await launchDevhub()
  await addProjectViaApi(page, dir)
  await page.getByRole('button', { name: '运行 managed' }).click()
  await expect
    .poll(async () =>
      fetch(`http://127.0.0.1:${port}`)
        .then((r) => r.text())
        .catch(() => '')
    )
    .toBe('ready')
  try {
    await page.evaluate(
      (value) =>
        (window as unknown as DevhubWindow).devhub.updateSettings({ protectedPorts: [value] }),
      port
    )
    // Capture the native warning without replacing the real quit or process-management path.
    await app.evaluate(({ dialog }) => {
      Object.defineProperty(dialog, 'showMessageBox', {
        value: async (options: { detail?: string }) => {
          Reflect.set(globalThis, '__quitProtectionWarning', options.detail ?? '')
          return { response: 0, checkboxChecked: false }
        }
      })
    })
    await app.evaluate(({ app: electronApp }) => {
      electronApp.quit()
    })
    await expect
      .poll(() =>
        app.evaluate(() => Reflect.get(globalThis, '__quitProtectionWarning') as string | undefined)
      )
      .toContain(`受保护端口 ${port}`)
    expect(app.process().exitCode).toBeNull()
    expect(await fetch(`http://127.0.0.1:${port}`).then((r) => r.text())).toBe('ready')
  } finally {
    await page
      .evaluate(() =>
        (window as unknown as DevhubWindow).devhub.updateSettings({ protectedPorts: [] })
      )
      .catch(() => undefined)
  }
  await app.close()
  await expect
    .poll(async () =>
      fetch(`http://127.0.0.1:${port}`)
        .then(() => true)
        .catch(() => false)
    )
    .toBe(false)
})

test('protected port settings survive a desktop restart', async ({ launchDevhub }) => {
  const first = await launchDevhub()
  await first.page.getByRole('button', { name: '端口占用', exact: true }).click()
  const panel = first.page.getByRole('region', { name: '受保护端口' })
  await panel.getByLabel('要保护的端口').fill('5432')
  await panel.getByRole('button', { name: '添加保护' }).click()
  await expect(panel.getByRole('list', { name: '受保护端口列表' })).toContainText('5432')
  await first.app.close()
  const second = await launchDevhub()
  await second.page.getByRole('button', { name: '端口占用', exact: true }).click()
  const restored = second.page.getByRole('region', { name: '受保护端口' })
  await expect(restored.getByRole('list', { name: '受保护端口列表' })).toContainText('5432')
  await restored.getByRole('button', { name: '取消保护端口 5432' }).click()
  await expect(restored.getByText('尚未设置受保护端口。')).toBeVisible()
})

test('automatic port takeover cannot stop a protected managed task', async ({
  launchDevhub,
  createProject
}) => {
  test.skip(process.platform !== 'linux', 'verifies Linux socket ownership')
  const port = await freePort()
  const dir = await createProject('protected-takeover', {
    'package.json': packageJson({}),
    'server.js': `require('http').createServer((req, res) => res.end(process.argv[2])).listen(${port}, '127.0.0.1')`,
    '.devhub.yaml': `scripts:\n  first:\n    command: node server.js first\n    port: ${port}\n  second:\n    command: node server.js second\n    port: ${port}\n    portConflictPolicy: terminate\n`
  })
  const { page } = await launchDevhub()
  await addProjectViaApi(page, dir)
  await page.getByRole('button', { name: '运行 first' }).click()
  await expect
    .poll(async () =>
      fetch(`http://127.0.0.1:${port}`)
        .then((r) => r.text())
        .catch(() => '')
    )
    .toBe('first')
  try {
    await page.evaluate(
      (value) =>
        (window as unknown as DevhubWindow).devhub.updateSettings({ protectedPorts: [value] }),
      port
    )
    await page.getByRole('button', { name: '运行 second' }).click()
    await expect(page.getByText(`受保护端口 ${port}`, { exact: false })).toBeVisible()
    expect(await fetch(`http://127.0.0.1:${port}`).then((r) => r.text())).toBe('first')
  } finally {
    await page
      .evaluate(() =>
        (window as unknown as DevhubWindow).devhub.updateSettings({ protectedPorts: [] })
      )
      .catch(() => undefined)
  }
  await page.getByRole('button', { name: '运行 second' }).click()
  await expect
    .poll(async () =>
      fetch(`http://127.0.0.1:${port}`)
        .then((r) => r.text())
        .catch(() => '')
    )
    .toBe('second')
})

test('orphan cleanup refuses a protected listener and succeeds after unprotecting', async ({
  launchDevhub,
  workDir
}) => {
  test.skip(process.platform !== 'linux', 'uses a real Linux detached session')
  const child = spawn(
    process.execPath,
    [
      '-e',
      `
    require('net').createServer().listen(0, '127.0.0.1', function () {
      process.send({ port: this.address().port });
    });
  `
    ],
    { detached: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
  )
  try {
    const [raw] = await once(child, 'message')
    const { port } = raw as { port: number }
    const pid = child.pid!
    const stat = await readFile(`/proc/${pid}/stat`, 'utf8')
    const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]
    const boot = (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim()
    const dataDir = join(workDir, 'userdata')
    await mkdir(dataDir, { recursive: true })
    await writeFile(
      join(dataDir, 'settings.json'),
      JSON.stringify({ version: 1, settings: { ...defaultSettings, protectedPorts: [port] } })
    )
    await writeFile(
      join(dataDir, 'runs.json'),
      JSON.stringify({
        version: 1,
        runs: [
          {
            runId: 'old-run',
            pid,
            projectId: 'old-project',
            title: 'old task',
            command: 'node',
            startedAt: '2026-01-01T00:00:00.000Z',
            identity: `${boot}:${start}`
          }
        ]
      })
    )
    const { page } = await launchDevhub()
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as DevhubWindow).devhub.listOrphanedRuns())
      )
      .toEqual(expect.arrayContaining([expect.objectContaining({ pid })]))
    const error = await page.evaluate(async () => {
      try {
        await (window as unknown as DevhubWindow).devhub.killOrphanedRuns()
        return null
      } catch (failure) {
        return failure instanceof Error ? failure.message : String(failure)
      }
    })
    expect(error).toContain(`受保护端口 ${port}`)
    expect(child.exitCode).toBeNull()
    expect(child.signalCode).toBeNull()
    await page.evaluate(() =>
      (window as unknown as DevhubWindow).devhub.updateSettings({ protectedPorts: [] })
    )
    const exited = once(child, 'exit')
    await page.evaluate(() => (window as unknown as DevhubWindow).devhub.killOrphanedRuns())
    await exited
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGKILL')
      await exited
    }
  }
})
