import { useEffect, useState, useSyncExternalStore } from 'react'
import { api, events } from '@renderer/api'
import { createPromptController } from './prompt-controller'
import { PromptEditor } from './prompt-editor'
import { PromptList } from './prompt-list'
import { PromptSyncBar } from './prompt-sync-bar'
import { PromptTransferActions } from './prompt-transfer-actions'
import { PromptClientBar } from './prompt-client-bar'

interface PromptWorkspaceProps {
  narrow: boolean
  onOpenProject: (id: string) => void
}

const controller = createPromptController({
  api,
  clipboard: (text) => navigator.clipboard.writeText(text),
  now: () => new Date().toISOString(),
  newId: () => crypto.randomUUID()
})

export function PromptWorkspace({
  narrow,
  onOpenProject
}: PromptWorkspaceProps): React.JSX.Element {
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot
  )
  const [showEditor, setShowEditor] = useState(false)
  useEffect(() => {
    void controller.load()
    return events.subscribe((event) => {
      if (event.type === 'prompts-updated') void controller.load()
    })
  }, [])
  const selected = state.rows.find((row) => row.document.id === state.selectedId)
  const detailOpen = showEditor && state.draft !== null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PromptSyncBar />
      <PromptTransferActions />
      <PromptClientBar
        selected={selected?.document}
        documents={state.rows.map((row) => row.document)}
        values={state.values}
      />
      {state.error && (
        <div
          role="alert"
          className="border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive"
        >
          {state.error}
        </div>
      )}
      {state.loading && state.rows.length === 0 ? (
        <div className="p-6 text-sm text-muted-foreground">正在加载提示词…</div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {(!narrow || !detailOpen) && (
            <PromptList
              rows={controller.visible()}
              allRows={state.rows}
              query={state.query}
              selectedId={state.selectedId}
              onQuery={controller.setQuery}
              onSelect={(id) => {
                controller.select(id)
                setShowEditor(true)
              }}
              onCreate={() => {
                controller.create()
                setShowEditor(true)
              }}
            />
          )}
          {(!narrow || detailOpen) &&
            (state.draft ? (
              <PromptEditor
                draft={state.draft}
                row={selected}
                values={state.values}
                saving={state.saving}
                secretWarning={state.secretWarning}
                staleDraft={state.staleDraft}
                narrow={narrow}
                controller={controller}
                onBack={() => setShowEditor(false)}
                onOpenProject={onOpenProject}
              />
            ) : (
              <div className="hidden flex-1 items-center justify-center text-sm text-muted-foreground md:flex">
                选择或新建提示词开始编辑
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
