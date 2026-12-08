import { mkdir, readFile, realpath, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { addProjectViaApi, packageJson, test, expect, type DevhubWindow } from '../support/fixtures'

test('prompts to restore running scripts, interactive shells, and batch groups after restart', async ({
  launchDevhub,
  createProject
}) => {
  const dir = await createProject('recovery-app', {
    'package.json': packageJson({
      web: 'node -e "console.log(\'WEB_READY\'); setInterval(() => {}, 1000)"',
      worker: 'node -e "console.log(\'WORKER_READY\'); setInterval(() => {}, 1000)"'
    })
  })

  const first = await launchDevhub()
  await addProjectViaApi(first.page, dir)

  // Create a batch group for `web`, start it, plus start standalone `worker` and an interactive shell.
  await first.page.evaluate(async () => {
    const api = (window as unknown as DevhubWindow).devhub
    const project = (await api.listProjects())[0]!
    const group = await api.saveGroup({
      name: '前端服务组',
      mode: 'parallel',
      steps: [
        {
          projectId: project.id,
          scriptId: 'npm:web',
          executionKind: 'persistent',
          continueWhen: { type: 'output', text: 'WEB_READY', timeoutSeconds: 30 }
        }
      ]
    })
    const shells = await api.listShells()
    await api.startGroup(group.id)
    await api.startScript(project.id, 'npm:worker')
    await api.startShell(project.id, shells[0]!.id)
  })

  await expect
    .poll(
      async () =>
        (
          await first.page.evaluate(() => (window as unknown as DevhubWindow).devhub.listRuns())
        ).filter((run) => run.status !== 'exited').length
    )
    .toBe(3)

  await first.app.close()

  // Relaunch: recovery dialog appears with the batch group, standalone script, and shell.
  const second = await launchDevhub()
  const dialog = second.page.getByRole('dialog', { name: /恢复上次退出前运行的任务/ })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('前端服务组')
  await expect(dialog).toContainText('recovery-app · worker')
  await expect(dialog).toContainText('recovery-app · 终端 1')

  await dialog.getByRole('button', { name: '一键恢复' }).click()
  await expect(dialog).toBeHidden()

  // Wait until all 3 runs (1 group script + 1 standalone script + 1 shell) are running again.
  await expect
    .poll(
      async () =>
        (
          await second.page.evaluate(() => (window as unknown as DevhubWindow).devhub.listRuns())
        ).filter((run) => run.status !== 'exited').length,
      { timeout: 15_000 }
    )
    .toBe(3)

  await second.app.close()

  // Relaunch again and choose "暂不恢复"; a third launch should not prompt.
  const third = await launchDevhub()
  const dismissDialog = third.page.getByRole('dialog', { name: /恢复上次退出前运行的任务/ })
  await expect(dismissDialog).toBeVisible()
  await dismissDialog.getByRole('button', { name: '暂不恢复' }).click()
  await expect(dismissDialog).toBeHidden()
  await third.app.close()

  const fourth = await launchDevhub()
  await expect(fourth.page.getByRole('dialog', { name: /恢复/ })).toHaveCount(0)
})

test('shows update recovery prompt when snapshot reason is update', async ({
  launchDevhub,
  createProject,
  workDir
}) => {
  const dir = await createProject('update-app', {
    'package.json': packageJson({
      serve: 'node -e "console.log(\'UP\'); setInterval(() => {}, 1000)"'
    })
  })

  const first = await launchDevhub()
  await addProjectViaApi(first.page, dir)
  await first.page.getByRole('button', { name: '运行 serve', exact: true }).click()
  await expect(first.page.getByRole('button', { name: '停止 serve', exact: true })).toBeVisible()
  await first.app.close()

  // Simulate an update install snapshot written right before quitAndInstall().
  const recoveryPath = join(workDir, 'userdata', 'session-recovery.json')
  const saved = JSON.parse(await readFile(recoveryPath, 'utf8')) as {
    reason: string
    appVersion: string
  }
  saved.reason = 'update'
  saved.appVersion = '0.0.1'
  await writeFile(recoveryPath, JSON.stringify(saved, null, 2))

  const second = await launchDevhub()
  const dialog = second.page.getByRole('dialog', { name: /更新完成，是否恢复之前的任务/ })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('已从 v0.0.1 更新到')
  await expect(dialog).toContainText('update-app · serve')
  await dialog.getByRole('button', { name: '一键恢复' }).click()
  await expect(dialog).toBeHidden()
  await expect(second.page.getByRole('button', { name: '停止 serve', exact: true })).toBeVisible()
})

test('restores interactive shell working directory after cd and falls back when removed', async ({
  launchDevhub,
  createProject,
  workDir
}) => {
  const projectDir = await realpath(
    await createProject('shell-cwd-app', {
      'package.json': packageJson({ dev: 'node -e "console.log(1)"' })
    })
  )
  const rawTargetDir = join(workDir, 'cd-destination')
  await mkdir(rawTargetDir, { recursive: true })
  const targetDir = await realpath(rawTargetDir)

  const first = await launchDevhub()
  await addProjectViaApi(first.page, projectDir)

  const shellRunId = await first.page.evaluate(async (dest) => {
    const api = (window as unknown as DevhubWindow).devhub
    const project = (await api.listProjects())[0]!
    const shells = await api.listShells()
    const run = await api.startShell(project.id, shells[0]!.id)
    await api.writeRunInput(
      run.id,
      `cd "${dest}" && node -e "console.log('READY_IN:' + process.cwd())"\r`
    )
    return run.id
  }, targetDir)

  await expect
    .poll(
      async () => {
        const output = (
          await first.page.evaluate(
            (id) => (window as unknown as DevhubWindow).devhub.getRunOutput(id),
            shellRunId
          )
        ).data
        const afterReady = output.split(`READY_IN:${targetDir}`)[1]
        return Boolean(afterReady && afterReady.includes('$'))
      },
      { timeout: 15_000 }
    )
    .toBe(true)

  await first.app.close()

  // Restart and restore: the shell should open in targetDir.
  const second = await launchDevhub()
  const dialog = second.page.getByRole('dialog', { name: /恢复上次退出前运行的任务/ })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '一键恢复' }).click()
  await expect(dialog).toBeHidden()

  const restoredId = await second.page.evaluate(async () => {
    const api = (window as unknown as DevhubWindow).devhub
    const runs = await api.listRuns()
    const shell = runs.find((run) => run.kind === 'shell' && run.status !== 'exited')!
    await api.writeRunInput(shell.id, `node -e "console.log('RESTORED_IN:' + process.cwd())"\r`)
    return shell.id
  })

  await expect
    .poll(
      async () =>
        (
          await second.page.evaluate(
            (id) => (window as unknown as DevhubWindow).devhub.getRunOutput(id),
            restoredId
          )
        ).data,
      { timeout: 15_000 }
    )
    .toContain(`RESTORED_IN:${targetDir}`)

  await second.app.close()

  // Delete targetDir before the next restart: restore must safely fall back to projectDir.
  await rm(targetDir, { recursive: true, force: true })

  const third = await launchDevhub()
  const fallbackDialog = third.page.getByRole('dialog', { name: /恢复上次退出前运行的任务/ })
  await expect(fallbackDialog).toBeVisible()
  await fallbackDialog.getByRole('button', { name: '一键恢复' }).click()
  await expect(fallbackDialog).toBeHidden()

  const fallbackId = await third.page.evaluate(async () => {
    const api = (window as unknown as DevhubWindow).devhub
    const runs = await api.listRuns()
    const shell = runs.find((run) => run.kind === 'shell' && run.status !== 'exited')!
    await api.writeRunInput(shell.id, `node -e "console.log('FALLBACK_IN:' + process.cwd())"\r`)
    return shell.id
  })

  await expect
    .poll(
      async () =>
        (
          await third.page.evaluate(
            (id) => (window as unknown as DevhubWindow).devhub.getRunOutput(id),
            fallbackId
          )
        ).data,
      { timeout: 15_000 }
    )
    .toContain(`FALLBACK_IN:${projectDir}`)
})
