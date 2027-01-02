import { useReducer } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Info, Save } from 'lucide-react'
import type { Project, ProjectConfigFile } from '@devhub/shared'
import { access, api, shell } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { EditorButtons } from '@renderer/features/editors/editor-buttons'
import { useDebouncedValue } from '@renderer/lib/use-debounced-value'
import { toast } from '@renderer/lib/toast'
import {
  beginEditing,
  configScriptChips,
  describeValidation,
  discard,
  edit,
  formatYaml,
  isDirty,
  undo,
  type ConfigEditorState
} from './config-editor-state'
import { ConfigEditorBox } from './project-settings-editor'
import { useProjectConfig, useWriteProjectConfig } from './use-project-config'

const docsUrl = 'https://delta1035.github.io/devhub/guide/devhub-yaml'

type Action =
  { type: 'edit'; draft: string } | { type: 'undo' } | { type: 'format' } | { type: 'discard' }

const reducer = (state: ConfigEditorState, action: Action): ConfigEditorState => {
  switch (action.type) {
    case 'edit':
      return edit(state, action.draft)
    case 'undo':
      return undo(state)
    case 'format':
      return edit(state, formatYaml(state.draft))
    case 'discard':
      return discard(state)
  }
}

const fileNameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path

interface ProjectSettingsScriptsProps {
  project: Project
  /** Scripts found in the project, custom ones included. */
  detectedCount: number
}

/** The project's `.devhub.yaml`, edited as text and saved to disk (ADR 0008). */
export function ProjectSettingsScripts({
  project,
  detectedCount
}: ProjectSettingsScriptsProps): React.JSX.Element {
  const config = useProjectConfig(project.id)
  const file = config.data
  if (!file) {
    return (
      <p className="text-xs text-muted-foreground">
        {config.isError ? config.error.message : '正在读取配置文件…'}
      </p>
    )
  }
  // A change on disk (a save, or an edit elsewhere) restarts the editor from the file.
  return (
    <ConfigEditor key={file.content} project={project} file={file} detectedCount={detectedCount} />
  )
}

function ConfigEditor({
  project,
  file,
  detectedCount
}: {
  project: Project
  file: ProjectConfigFile
  detectedCount: number
}): React.JSX.Element {
  const [state, dispatch] = useReducer(reducer, file.content, beginEditing)
  const write = useWriteProjectConfig()
  const dirty = isDirty(state)
  const readOnly = !access.manage

  // The text is checked as the user pauses typing; the result shown is always for the current text.
  const checked = useDebouncedValue(state.draft, 300)
  const validation = useQuery({
    queryKey: ['projects', project.id, 'config', 'validate', checked],
    queryFn: () => api.validateProjectConfig(checked),
    staleTime: Infinity
  })
  const result = checked === state.draft ? validation.data : undefined
  const view = describeValidation(result, dirty)
  const fileName = fileNameOf(file.path)

  const handleSave = (): void => {
    write.mutate(
      { projectId: project.id, content: state.draft },
      {
        onSuccess: (saved) => toast.success(`已保存到 ${fileNameOf(saved.path)}`),
        onError: (error: Error) => toast.error(`保存失败：${error.message}`)
      }
    )
  }

  const openDocs = (): void => {
    if (shell) shell.openExternal(docsUrl).catch((error: Error) => toast.error(error.message))
    else window.open(docsUrl, '_blank', 'noopener')
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="font-heading text-sm font-semibold text-foreground">自定义脚本</h4>
          <p className="text-xs text-muted-foreground">
            已检测 {detectedCount} 个脚本。保存后写入{' '}
            <code className="font-mono text-foreground">{file.path}</code>
            ，立即生效。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={openDocs}
            className="h-7 gap-1 border-border bg-secondary/60 px-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <Info className="size-3" />
            查看文档
          </Button>
          <EditorButtons
            projectId={project.id}
            projectName={project.name}
            variant="labeled"
            onError={(error: Error) => toast.error(error.message)}
          />
          {!readOnly && dirty && (
            <Button
              variant="outline"
              size="sm"
              disabled={write.isPending}
              onClick={() => {
                dispatch({ type: 'discard' })
                toast.info('已放弃未保存修改')
              }}
              className="h-8 border-border bg-transparent text-xs text-muted-foreground hover:text-foreground"
            >
              放弃更改
            </Button>
          )}
          {!readOnly && (
            <Button
              size="sm"
              disabled={!dirty || write.isPending || view.tone === 'error'}
              onClick={handleSave}
              className="h-8 gap-1.5 px-3 text-xs font-semibold bg-primary text-primary-foreground shadow-xs hover:bg-primary/90"
            >
              <Save className="size-3.5" />
              保存设置
            </Button>
          )}
        </div>
      </div>
      {readOnly && (
        <p className="text-xs text-muted-foreground">
          <ExternalLink className="mr-1 inline size-3" />
          远程客户端只能查看：修改配置文件请在桌面端进行。
        </p>
      )}
      <ConfigEditorBox
        fileName={fileName}
        filePath={file.path}
        value={state.draft}
        isDirty={dirty}
        canUndo={state.history.length > 0}
        readOnly={readOnly}
        validation={view}
        chips={result?.ok ? configScriptChips(result.config) : []}
        onChange={(draft) => dispatch({ type: 'edit', draft })}
        onFormat={() => dispatch({ type: 'format' })}
        onUndo={() => dispatch({ type: 'undo' })}
      />
    </div>
  )
}
