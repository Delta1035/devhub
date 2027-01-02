import { spawn } from 'child_process'
import { once } from 'events'
import {
  addProjectViaApi,
  freePort,
  packageJson,
  test,
  expect,
  type DevhubWindow
} from '../support/fixtures'

test('confirms before stopping a selected external listener', async ({
  launchDevhub,
  createProject
}) => {
  test.slow()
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
    { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
  )
  try {
    const [raw] = await once(child, 'message')
    const { port } = raw as { port: number }
    const dir = await createProject('external-conflict', {
      'package.json': packageJson({}),
      '.devhub.yaml': `scripts:\n  web:\n    command: node server.js\n    port: ${port}\n`,
      'server.js': 'console.log("started")'
    })
    const { page } = await launchDevhub()
    await addProjectViaApi(page, dir)
    await page
      .getByRole('navigation', { name: '功能导航' })
      .getByRole('button', { name: '端口占用' })
      .click()
    await page.getByRole('textbox', { name: '搜索端口或进程' }).fill(String(port))
    const row = page
      .getByRole('list', { name: 'TCP 监听端口' })
      .getByRole('listitem')
      .filter({ hasText: String(port) })
    await expect(row).toContainText(`PID ${child.pid}`)
    await expect(row).toContainText('external-conflict / web')
    await row.getByRole('button', { name: `结束进程 PID ${child.pid}` }).click()
    await expect(page.getByRole('dialog')).toContainText(`PID ${child.pid}`)
    await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
    expect(child.exitCode).toBeNull()
    expect(child.signalCode).toBeNull()
    await row.getByRole('button', { name: `结束进程 PID ${child.pid}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认结束' }).click()
    // Windows runs multiple verified CIM/PowerShell snapshots per external listener stop.
    await expect(page.getByRole('status').filter({ hasText: '处理结果' })).toContainText(
      `PID ${child.pid}：已结束`,
      { timeout: 60_000 }
    )
    await expect(page.getByRole('status').filter({ hasText: '处理结果' })).toContainText(
      `端口 ${port}：已释放`
    )
    await expect.poll(() => child.exitCode !== null || child.signalCode !== null).toBe(true)
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGKILL')
      await exited
    }
  }
})

test('cancels and then stops a managed task through its normal run lifecycle', async ({
  launchDevhub,
  createProject
}) => {
  const port = await freePort()
  const dir = await createProject('managed-port', {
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
  await page
    .getByRole('navigation', { name: '功能导航' })
    .getByRole('button', { name: '端口占用' })
    .click()
  await page.getByRole('textbox', { name: '搜索端口或进程' }).fill(String(port))
  const row = page
    .getByRole('list', { name: 'TCP 监听端口' })
    .getByRole('listitem')
    .filter({ hasText: String(port) })
  const owner = row.locator('div').filter({ hasText: '将停止任务 managed' }).last()
  await owner.getByRole('button', { name: /结束进程 PID/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: '取消' }).click()
  await expect
    .poll(async () =>
      fetch(`http://127.0.0.1:${port}`)
        .then((r) => r.text())
        .catch(() => '')
    )
    .toBe('ready')
  await owner.getByRole('button', { name: /结束进程 PID/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: '确认结束' }).click()
  await expect(page.getByRole('status').filter({ hasText: '处理结果' })).toContainText(
    `端口 ${port}：已释放`
  )
  await expect
    .poll(() => page.evaluate(() => (window as unknown as DevhubWindow).devhub.listRuns()))
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scriptId: 'custom:managed', status: 'exited' })
      ])
    )
})

test('stopping a managed task preserves an external listener on the same port', async ({
  launchDevhub,
  createProject
}) => {
  test.skip(process.platform !== 'linux', 'uses two distinct Linux loopback addresses')
  const child = spawn(
    process.execPath,
    [
      '-e',
      `
    require('net').createServer().listen(0, '127.0.0.2', function () {
      process.send({ port: this.address().port });
    });
  `
    ],
    { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
  )
  try {
    const [raw] = await once(child, 'message')
    const { port } = raw as { port: number }
    const dir = await createProject('mixed-owners', {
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
    await page
      .getByRole('navigation', { name: '功能导航' })
      .getByRole('button', { name: '端口占用' })
      .click()
    await page.getByRole('textbox', { name: '搜索端口或进程' }).fill(String(port))
    const row = page
      .getByRole('list', { name: 'TCP 监听端口' })
      .getByRole('listitem')
      .filter({ hasText: String(port) })
    await expect(row).toContainText(`PID ${child.pid}`)
    const owner = row.locator('div').filter({ hasText: '将停止任务 managed' }).last()
    await owner.getByRole('button', { name: /结束进程 PID/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: '确认结束' }).click()
    await expect(page.getByRole('status').filter({ hasText: '处理结果' })).toContainText(
      `端口 ${port}：仍被占用`
    )
    expect(child.exitCode).toBeNull()
    expect(child.signalCode).toBeNull()
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGKILL')
      await exited
    }
  }
})

test('batch stops selected external listeners while preserving an unselected one', async ({
  launchDevhub,
  createProject
}) => {
  test.slow()
  const children = Array.from({ length: 3 }, () =>
    spawn(
      process.execPath,
      [
        '-e',
        `
    require('net').createServer().listen(0, '127.0.0.1', function () {
      process.send({ port: this.address().port });
    });
  `
      ],
      { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }
    )
  )
  try {
    const messages = await Promise.all(children.map((child) => once(child, 'message')))
    const ports = messages.map(([raw]) => (raw as { port: number }).port)
    const dir = await createProject('batch-ports', {
      'package.json': packageJson({}),
      '.devhub.yaml': `scripts:\n  first:\n    command: node server.js\n    port: ${ports[0]}\n  second:\n    command: node server.js\n    port: ${ports[1]}\n  untouched:\n    command: node server.js\n    port: ${ports[2]}\n`,
      'server.js': 'console.log("fixture")'
    })
    const { page } = await launchDevhub()
    await addProjectViaApi(page, dir)
    await page
      .getByRole('navigation', { name: '功能导航' })
      .getByRole('button', { name: '端口占用' })
      .click()
    await page
      .getByRole('checkbox', { name: `选择端口 ${ports[0]} 的进程 PID ${children[0]!.pid}` })
      .check()
    await page
      .getByRole('checkbox', { name: `选择端口 ${ports[1]} 的进程 PID ${children[1]!.pid}` })
      .check()
    await page.getByRole('button', { name: '结束已选进程（2）' }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(`PID ${children[0]!.pid}`)
    await expect(dialog).toContainText(`PID ${children[1]!.pid}`)
    await dialog.getByRole('button', { name: '确认结束' }).click()
    const result = page.getByRole('status').filter({ hasText: '处理结果' })
    // Windows runs multiple verified CIM/PowerShell snapshots for each selected process.
    await expect(result).toContainText(`PID ${children[0]!.pid}：已结束`, { timeout: 90_000 })
    await expect(result).toContainText(`PID ${children[1]!.pid}：已结束`)
    await expect
      .poll(() =>
        children.slice(0, 2).every((child) => child.exitCode !== null || child.signalCode !== null)
      )
      .toBe(true)
    expect(children[2]!.exitCode).toBeNull()
    expect(children[2]!.signalCode).toBeNull()
  } finally {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = once(child, 'exit')
        child.kill('SIGKILL')
        await exited
      }
    }
  }
})
