import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '../support/fixtures'

test('imports, applies and restores client instructions in an isolated home', async ({
  workDir,
  launchDevhub
}) => {
  const homeDir = join(workDir, 'home')
  const claude = join(homeDir, '.claude', 'CLAUDE.md')
  const codex = join(homeDir, '.codex', 'AGENTS.md')
  await mkdir(join(homeDir, '.claude'), { recursive: true })
  await mkdir(join(homeDir, '.codex'), { recursive: true })
  await writeFile(claude, 'Claude original')
  await writeFile(codex, 'Codex original')

  const { app, page } = await launchDevhub({ homeDir })
  await page.getByRole('button', { name: '提示词', exact: true }).click()
  const clients = page.getByRole('region', { name: '客户端指令' })
  const claudeCard = clients.locator('div.rounded-md').filter({ hasText: 'Claude Code' })
  const codexCard = clients.locator('div.rounded-md').filter({ hasText: 'Codex' })
  page.on('dialog', (dialog) => void dialog.accept())
  await codexCard.getByRole('button', { name: '导入现有指令' }).click()
  await expect(page.getByText('Codex 原有提示词')).toBeVisible()
  await page.getByText('Codex 原有提示词').first().click()
  await claudeCard.getByRole('button', { name: '应用所选提示词' }).click()
  await expect.poll(() => readFile(claude, 'utf8')).toBe('Codex original')
  await expect(claudeCard.getByText(/已启用：Codex 原有提示词/)).toBeVisible()
  await app.close()

  const restarted = await launchDevhub({ homeDir })
  await restarted.page.getByRole('button', { name: '提示词', exact: true }).click()
  const card = restarted.page
    .getByRole('region', { name: '客户端指令' })
    .locator('div.rounded-md')
    .filter({ hasText: 'Claude Code' })
  await expect(card.getByText(/已启用：Codex 原有提示词/)).toBeVisible()
  restarted.page.on('dialog', (dialog) => void dialog.accept())
  await card.getByRole('button', { name: '停用并恢复' }).click()
  await expect.poll(() => readFile(claude, 'utf8')).toBe('Claude original')
  expect(await readFile(codex, 'utf8')).toBe('Codex original')
})

test('preserves an external edit until the user explicitly releases it', async ({
  workDir,
  launchDevhub
}) => {
  const homeDir = join(workDir, 'home')
  const file = join(homeDir, '.codex', 'AGENTS.md')
  await mkdir(join(homeDir, '.codex'), { recursive: true })
  await writeFile(file, 'Original')
  const { page } = await launchDevhub({ homeDir })
  page.on('dialog', (dialog) => void dialog.accept())
  await page.getByRole('button', { name: '提示词', exact: true }).click()
  const clients = page.getByRole('region', { name: '客户端指令' })
  const card = clients.locator('div.rounded-md').filter({ hasText: 'Codex' })
  await card.getByRole('button', { name: '导入现有指令' }).click()
  await page.getByText('Codex 原有提示词').first().click()
  await card.getByRole('button', { name: '应用所选提示词' }).click()
  await expect(card.getByText(/已启用/)).toBeVisible()
  await writeFile(file, 'External edit')
  await clients.getByRole('button', { name: '刷新状态' }).click()
  await expect(card.getByText('文件已被外部修改')).toBeVisible()
  await expect(card.getByRole('button', { name: '应用所选提示词' })).toBeDisabled()
  await card.getByRole('button', { name: '保留外部修改' }).click()
  await expect(card.getByText('未管理')).toBeVisible()
  expect(await readFile(file, 'utf8')).toBe('External edit')
})
