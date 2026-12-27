import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, stubFolderPicker, test } from '../support/fixtures'

test('imports and exports a portable prompt directory from the desktop', async ({
  workDir,
  launchDevhub
}) => {
  const source = join(workDir, 'source')
  const destination = join(workDir, 'exports')
  await mkdir(join(source, 'prompts'), { recursive: true })
  await mkdir(destination)
  await writeFile(join(source, 'devhub-prompts.yaml'), 'schemaVersion: 1\n')
  const content = `---\nschemaVersion: 1\nid: 018f4f31-0cb2-7e8d-a2bb-5fc441834f71\ntitle: Imported Review\ntype: review\ntags: [frontend]\nscope: { kind: global }\nvariables: []\nfavorite: false\ncreatedAt: '2026-12-26T10:00:00.000Z'\nupdatedAt: '2026-12-26T10:00:00.000Z'\ncustomField: preserved\n---\nReview this code`
  await writeFile(join(source, 'prompts', 'review.md'), content)
  const { app, page } = await launchDevhub()
  await page.getByRole('button', { name: '提示词', exact: true }).click()
  await stubFolderPicker(app, source)
  await page.getByRole('button', { name: '导入目录' }).click()
  await expect(page.getByText('已导入 1 条提示词')).toBeVisible()
  await expect(page.getByText('Imported Review')).toBeVisible()
  await stubFolderPicker(app, destination)
  await page.getByRole('button', { name: '导出目录' }).click()
  await expect(page.getByText(/已导出到/)).toBeVisible()
  const [exportName] = await readdir(destination)
  expect(exportName).toBeTruthy()
  expect(await readFile(join(destination, exportName!, 'prompts', 'review.md'), 'utf8')).toBe(
    content
  )
})
