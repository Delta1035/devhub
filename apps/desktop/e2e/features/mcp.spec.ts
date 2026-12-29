import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '../support/fixtures'

const hasCodex = (() => {
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', ['codex'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

test('creates and toggles a Claude MCP without overwriting existing entries', async ({
  workDir,
  launchDevhub
}) => {
  const homeDir = join(workDir, 'home')
  await mkdir(homeDir, { recursive: true })
  const file = join(homeDir, '.claude.json')
  await writeFile(
    file,
    JSON.stringify({ theme: 'dark', mcpServers: { outside: { command: 'other' } } })
  )
  const { page } = await launchDevhub({ homeDir })
  await page.getByRole('button', { name: 'MCP', exact: true }).click()
  await page.getByRole('button', { name: '添加 MCP' }).click()
  await page.getByLabel('MCP 名称').fill('sample')
  await page.getByLabel('MCP 命令').fill('node')
  await page.getByLabel('MCP 参数').fill('server.js')
  await page.getByLabel('MCP 环境变量或请求头').fill('{"EXAMPLE":"value"}')
  await page.getByRole('button', { name: '保存 MCP' }).click()
  const toggle = page.getByRole('checkbox', { name: 'sample Claude Code' })
  await toggle.click()
  await expect(toggle).toBeChecked()
  expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({
    theme: 'dark',
    mcpServers: {
      outside: { command: 'other' },
      sample: { command: 'node', args: ['server.js'], env: { EXAMPLE: 'value' } }
    }
  })
  const external = JSON.parse(await readFile(file, 'utf8')) as {
    mcpServers: Record<string, { command: string }>
  }
  external.mcpServers.sample!.command = 'external-change'
  await writeFile(file, JSON.stringify(external))
  await toggle.click()
  await expect(page.getByRole('alert')).toContainText('发生变化')
  expect(JSON.parse(await readFile(file, 'utf8')).mcpServers.sample.command).toBe('external-change')
  page.once('dialog', (dialog) => void dialog.accept())
  await page
    .getByRole('row')
    .filter({ hasText: 'sample' })
    .getByRole('button', { name: '解除管理' })
    .click()
  await expect(toggle).not.toBeChecked()
  expect(JSON.parse(await readFile(file, 'utf8')).mcpServers.sample.command).toBe('external-change')
})

test('imports supported Claude entries without writing its configuration', async ({
  workDir,
  launchDevhub
}) => {
  const homeDir = join(workDir, 'home')
  await mkdir(homeDir, { recursive: true })
  const file = join(homeDir, '.claude.json')
  const original = JSON.stringify({
    mcpServers: { imported: { command: 'node', args: ['server.js'] }, skipped: { type: 'other' } }
  })
  await writeFile(file, original)
  const { page } = await launchDevhub({ homeDir })
  await page.getByRole('button', { name: 'MCP', exact: true }).click()
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: '从 Claude 导入' }).click()
  await expect(page.getByText('已导入 1 项，跳过 1 项')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'imported Claude Code' })).toBeChecked()
  expect(await readFile(file, 'utf8')).toBe(original)
})

test('writes Codex MCP with the installed CLI and preserves other TOML settings', async ({
  workDir,
  launchDevhub
}) => {
  test.skip(!hasCodex, 'Requires the real Codex CLI')
  const homeDir = join(workDir, 'home')
  await mkdir(join(homeDir, '.codex'), { recursive: true })
  const file = join(homeDir, '.codex', 'config.toml')
  await writeFile(file, '# keep\nmodel = "example"\n')
  const { page } = await launchDevhub({ homeDir })
  await page.getByRole('button', { name: 'MCP', exact: true }).click()
  await page.getByRole('button', { name: '添加 MCP' }).click()
  await page.getByLabel('MCP 名称').fill('codextest')
  await page.getByLabel('MCP 命令').fill('node')
  await page.getByRole('button', { name: '保存 MCP' }).click()
  const toggle = page.getByRole('checkbox', { name: 'codextest Codex' })
  await toggle.click()
  await expect(toggle).toBeChecked()
  await expect.poll(() => readFile(file, 'utf8')).toContain('codextest')
  expect(await readFile(file, 'utf8')).toContain('# keep')
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await expect.poll(() => readFile(file, 'utf8')).not.toContain('codextest')
})
