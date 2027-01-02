import type { ProjectConfig, ProjectConfigValidation } from '@devhub/shared'

/** Text of the config file as edited in the project settings. */
export interface ConfigEditorState {
  /** What is on disk. */
  saved: string
  /** What the user sees; equal to `saved` once everything is saved. */
  draft: string
  /** Earlier drafts, newest last, for undo. */
  history: string[]
}

const historyLimit = 20

export const beginEditing = (saved: string): ConfigEditorState => ({
  saved,
  draft: saved,
  history: []
})

/** The file changed on disk (saved, or edited elsewhere): show that and drop local edits. */
export const reloadEditing = (saved: string): ConfigEditorState => beginEditing(saved)

export const isDirty = (state: ConfigEditorState): boolean => state.draft !== state.saved

export function edit(state: ConfigEditorState, draft: string): ConfigEditorState {
  if (draft === state.draft) return state
  return { ...state, draft, history: [...state.history.slice(1 - historyLimit), state.draft] }
}

/** Nothing to undo leaves the state as it is. */
export function undo(state: ConfigEditorState): ConfigEditorState {
  const previous = state.history.at(-1)
  if (previous === undefined) return state
  return { ...state, draft: previous, history: state.history.slice(0, -1) }
}

export const discard = (state: ConfigEditorState): ConfigEditorState => beginEditing(state.saved)

/** The one formatting fix that is always safe: tabs are not allowed for indentation in YAML. */
export const formatYaml = (text: string): string =>
  text
    .split('\n')
    .map((line) => (line.trimStart().startsWith('#') ? line : line.replace(/\t/g, '  ')))
    .join('\n')

/** A command is written for one platform or for both. */
export function commandLabel(command: string | { windows?: string; linux?: string }): string {
  if (typeof command === 'string') return command
  return [
    command.windows && `windows: ${command.windows}`,
    command.linux && `linux: ${command.linux}`
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The custom scripts of a valid config, in file order. */
export function configScriptChips(config: ProjectConfig): { name: string; command: string }[] {
  return Object.entries(config.scripts).map(([name, entry]) => ({
    name,
    command: commandLabel(entry.command)
  }))
}

export interface ValidationView {
  tone: 'ok' | 'error'
  text: string
}

/** What to say about the text being edited. */
export function describeValidation(
  result: ProjectConfigValidation | undefined,
  dirty: boolean
): ValidationView {
  if (!result) return { tone: 'ok', text: dirty ? '正在检查…' : '已保存' }
  if (!result.ok) return { tone: 'error', text: result.error }
  const count = Object.keys(result.config.scripts).length
  return { tone: 'ok', text: `配置有效 · ${count} 个自定义脚本${dirty ? '（尚未保存）' : ''}` }
}
