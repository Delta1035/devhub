import { describe, expect, it } from 'vitest'
import {
  beginEditing,
  commandLabel,
  configScriptChips,
  describeValidation,
  discard,
  edit,
  formatYaml,
  isDirty,
  reloadEditing,
  undo
} from './config-editor-state'

describe('config editor state', () => {
  it('starts clean and becomes dirty only when the text changes', () => {
    const state = beginEditing('a: 1\n')
    expect(isDirty(state)).toBe(false)
    expect(isDirty(edit(state, 'a: 1\n'))).toBe(false)
    expect(isDirty(edit(state, 'a: 2\n'))).toBe(true)
  })

  it('undoes edits one by one and stops at the saved text', () => {
    const state = edit(edit(beginEditing('a: 1'), 'a: 2'), 'a: 3')
    expect(undo(state).draft).toBe('a: 2')
    expect(undo(undo(state)).draft).toBe('a: 1')
    const bottom = undo(undo(state))
    expect(bottom.draft).toBe('a: 1')
    expect(undo(bottom)).toBe(bottom)
  })

  it('discard restores the saved text and clears the history', () => {
    const state = edit(edit(beginEditing('a: 1'), 'a: 2'), 'a: 3')
    const discarded = discard(state)
    expect(discarded.draft).toBe('a: 1')
    expect(isDirty(discarded)).toBe(false)
    expect(undo(discarded)).toBe(discarded)
  })

  it('replaces everything when the file changed on disk', () => {
    const reloaded = reloadEditing('b: 1')
    expect(reloaded).toEqual(beginEditing('b: 1'))
  })

  it('keeps at most 20 earlier drafts', () => {
    let state = beginEditing('')
    for (let index = 1; index <= 25; index++) state = edit(state, `v${index}`)
    expect(state.history).toHaveLength(20)
    expect(state.history[0]).toBe('v5')
  })
})

describe('formatYaml', () => {
  it('turns tabs into two spaces outside comments', () => {
    expect(formatYaml('scripts:\n\tweb:\n\t\tcommand: vite\n#\tkeep')).toBe(
      'scripts:\n  web:\n    command: vite\n#\tkeep'
    )
  })
})

describe('commandLabel', () => {
  it('shows one command, or the one written for each platform', () => {
    expect(commandLabel('vite')).toBe('vite')
    expect(commandLabel({ windows: 'dir', linux: 'ls' })).toBe('windows: dir · linux: ls')
    expect(commandLabel({ linux: 'ls' })).toBe('linux: ls')
  })
})

describe('configScriptChips', () => {
  it('lists the scripts of a valid config in file order', () => {
    expect(
      configScriptChips({
        scripts: { mock: { command: 'node mock.js' }, api: { command: { windows: 'dir' } } }
      })
    ).toEqual([
      { name: 'mock', command: 'node mock.js' },
      { name: 'api', command: 'windows: dir' }
    ])
  })
})

describe('describeValidation', () => {
  const valid = {
    ok: true as const,
    config: { scripts: { a: { command: 'x' }, b: { command: 'y' } } }
  }

  it('reports the scripts of valid text, and that it is not saved yet', () => {
    expect(describeValidation(valid, false)).toEqual({
      tone: 'ok',
      text: '配置有效 · 2 个自定义脚本'
    })
    expect(describeValidation(valid, true).text).toBe('配置有效 · 2 个自定义脚本（尚未保存）')
  })

  it('shows the reason of invalid text', () => {
    expect(
      describeValidation({ ok: false, error: '.devhub.yaml 第 3 行不是有效的 YAML' }, true)
    ).toEqual({
      tone: 'error',
      text: '.devhub.yaml 第 3 行不是有效的 YAML'
    })
  })

  it('waits for a result, or calls clean text saved', () => {
    expect(describeValidation(undefined, true).text).toBe('正在检查…')
    expect(describeValidation(undefined, false).text).toBe('已保存')
  })
})
