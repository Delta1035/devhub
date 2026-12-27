import { describe, expect, it, vi } from 'vitest'
import type { PromptDocument, PromptView } from '@devhub/shared'
import { createPromptController } from './prompt-controller'

const item: PromptDocument = {
  schemaVersion: 1,
  id: '018f4f31-0cb2-7e8d-a2bb-5fc441834f71',
  title: 'Review',
  type: 'review',
  tags: ['react'],
  scope: { kind: 'global' },
  variables: [{ name: 'code', required: true }],
  favorite: false,
  createdAt: '2026-12-26T10:00:00.000Z',
  updatedAt: '2026-12-26T10:00:00.000Z',
  body: '{{code}}'
}

function setup() {
  let rows: PromptView[] = [{ document: item, projects: [] }]
  const api = {
    listPrompts: vi.fn(async () => rows),
    savePrompt: vi.fn(async (document: PromptDocument) => {
      rows = [{ document, projects: [] }]
      return document
    }),
    deletePrompt: vi.fn(async () => {
      rows = []
    }),
    recordPromptUse: vi.fn(async () => undefined)
  }
  const clipboard = vi.fn(async () => undefined)
  const controller = createPromptController({
    api,
    clipboard,
    now: () => '2026-12-27T10:00:00.000Z',
    newId: () => '018f4f31-0cb2-7e8d-a2bb-5fc441834f72'
  })
  return { controller, api, clipboard }
}

describe('prompt controller', () => {
  it('keeps drafts while switching and filters by search', async () => {
    const { controller } = setup()
    await controller.load()
    controller.select(item.id)
    controller.patchDraft({ title: 'Unsaved' })
    controller.create()
    controller.select(item.id)
    expect(controller.getSnapshot().draft?.title).toBe('Unsaved')
    controller.setQuery({ search: 'react' })
    expect(controller.visible()).toHaveLength(1)
    controller.setQuery({ search: 'missing' })
    expect(controller.visible()).toHaveLength(0)
  })

  it('blocks missing variables and records usage only after copying', async () => {
    const { controller, clipboard, api } = setup()
    await controller.load()
    controller.select(item.id)
    await controller.copy()
    expect(clipboard).not.toHaveBeenCalled()
    controller.setValue('code', 'hello')
    await controller.copy()
    expect(clipboard).toHaveBeenCalledWith('hello')
    expect(api.recordPromptUse).toHaveBeenCalledWith(item.id)
  })

  it('requires explicit confirmation for a suspected secret', async () => {
    const { controller, api } = setup()
    await controller.load()
    controller.select(item.id)
    controller.patchDraft({ body: 'password = "longpassword123"' })
    await controller.save()
    expect(controller.getSnapshot().secretWarning).toBe(true)
    expect(api.savePrompt).not.toHaveBeenCalled()
    await controller.save(true)
    expect(api.savePrompt).toHaveBeenCalledOnce()
  })

  it('protects an unsaved draft when a newer version arrives', async () => {
    const { controller, api } = setup()
    await controller.load()
    controller.select(item.id)
    controller.patchDraft({ title: 'My draft' })
    await api.savePrompt({ ...item, title: 'Remote update' })
    api.savePrompt.mockClear()
    await controller.load()
    expect(controller.getSnapshot().staleDraft).toBe(true)
    expect(controller.getSnapshot().draft?.title).toBe('My draft')
    await controller.save()
    expect(api.savePrompt).not.toHaveBeenCalled()
    controller.discardDraft()
    expect(controller.getSnapshot().draft?.title).toBe('Remote update')
  })
})
