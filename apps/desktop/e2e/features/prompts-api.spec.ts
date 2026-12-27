import { expect, test, type DevhubWindow } from '../support/fixtures'

test('prompt API persists local documents and usage through IPC', async ({ launchDevhub }) => {
  const first = await launchDevhub()
  const document = {
    schemaVersion: 1 as const,
    id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
    title: 'Review',
    type: 'review',
    tags: ['frontend'],
    scope: { kind: 'global' as const },
    variables: [],
    favorite: false,
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:00:00.000Z',
    body: 'Check the implementation'
  }
  await first.page.evaluate(async (input) => {
    const api = (window as unknown as DevhubWindow).devhub
    await api.savePrompt(input)
    await api.recordPromptUse(input.id)
  }, document)
  await first.app.close()
  const second = await launchDevhub()
  const results = await second.page.evaluate(() =>
    (window as unknown as DevhubWindow).devhub.listPrompts({ search: 'implementation' })
  )
  expect(results).toHaveLength(1)
  expect(results[0]?.document).toEqual(document)
  expect(results[0]?.lastUsedAt).toBeTruthy()
})
