import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '../support/fixtures'

test('imports skills and protects client changes through the desktop', async ({
  workDir,
  launchDevhub
}) => {
  const homeDir = join(workDir, 'home')
  const source = join(homeDir, '.claude', 'skills', 'example')
  await mkdir(source, { recursive: true })
  await writeFile(join(source, 'SKILL.md'), 'original')
  const { page } = await launchDevhub({ homeDir })
  await page.getByRole('button', { name: 'Skills', exact: true }).click()
  await page.getByRole('button', { name: '从 Claude 导入' }).click()
  await expect(page.getByText('已导入 1 项，跳过 0 项')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'example Claude Code' })).toBeChecked()
  expect(await readFile(join(source, 'SKILL.md'), 'utf8')).toBe('original')
  const codex = page.getByRole('checkbox', { name: 'example Codex' })
  await codex.click()
  await expect(codex).toBeChecked()
  const installed = join(homeDir, '.codex', 'skills', 'example', 'SKILL.md')
  expect(await readFile(installed, 'utf8')).toBe('original')
  await writeFile(installed, 'external edit')
  await codex.click()
  await expect(page.getByRole('alert')).toContainText('变化')
  expect(await readFile(installed, 'utf8')).toBe('external edit')
  const row = page.getByRole('row').filter({ hasText: 'example' })
  page.once('dialog', (dialog) => void dialog.accept())
  await row.getByRole('button', { name: '解除管理' }).last().click()
  await expect(codex).not.toBeChecked()
  await row.getByRole('checkbox', { name: 'example Claude Code' }).click()
  await expect(row.getByRole('checkbox', { name: 'example Claude Code' })).not.toBeChecked()
  const backups = join(homeDir, '.claude', '.devhub-skill-backups')
  const [backup] = await readdir(backups)
  expect(await readFile(join(backups, backup!, 'SKILL.md'), 'utf8')).toBe('original')
  page.once('dialog', (dialog) => void dialog.accept())
  await row.getByRole('button', { name: '卸载' }).click()
  await expect(row).toHaveCount(0)
  expect(await readFile(installed, 'utf8')).toBe('external edit')
  await page.getByRole('button', { name: '恢复备份' }).click()
  await expect(row).toHaveCount(1)
  await expect(row.getByRole('checkbox', { name: 'example Claude Code' })).not.toBeChecked()
})
