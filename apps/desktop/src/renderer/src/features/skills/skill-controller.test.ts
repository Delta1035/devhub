import { describe, expect, it } from 'vitest'
import { createSkillController } from './skill-controller'
import { createMockSkillApi } from '../../api/mock-skills'

describe('Skill controller', () => {
  it('installs, filters, toggles and reports failures', async () => {
    const api = createMockSkillApi()
    const controller = createSkillController(api)
    controller.patch({
      name: 'demo',
      url: 'https://example.com/a/repo',
      branch: 'main',
      path: 'skills/demo'
    })
    await controller.install()
    expect(controller.getSnapshot().rows.map((row) => row.name)).toEqual(['demo'])
    controller.setQuery('absent')
    expect(controller.visible()).toEqual([])
    controller.setQuery('demo')
    await controller.toggle('demo', 'claude', true)
    expect(controller.visible()[0]?.enabled.claude).toBe(true)
    controller.patch({ name: 'bad name' })
    await controller.install()
    expect(controller.getSnapshot().error).toBeTruthy()
  })
})
