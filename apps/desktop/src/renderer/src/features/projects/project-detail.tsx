import { useEffect, useState } from 'react'
import { TriangleAlert, X } from 'lucide-react'
import type { Project, ScriptSortOrder } from '@devhub/shared'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@renderer/components/ui/alert'
import { Button } from '@renderer/components/ui/button'
import { useGroups } from '@renderer/features/groups/use-groups'
import { useRuns, useStartScript } from '@renderer/features/runs/use-runs'
import { ScriptList } from '@renderer/features/scripts/script-list'
import {
  SCRIPT_SORT_STORAGE_KEY,
  getStoredScriptSortOrder
} from '@renderer/features/scripts/script-sort'
import { useProjectScripts } from '@renderer/features/scripts/use-scripts'
import { TerminalPanel } from '@renderer/features/terminal/terminal-panel'
import { ProjectHeader } from './project-header'
import { ProjectGroupList } from './project-settings-groups'
import { ProjectHistoryTab } from './project-history-tab'
import { ProjectSettingsTab } from './project-settings-tab'
import { ProjectSubnav, type ProjectViewTab } from './project-subnav'

export function ProjectDetail({
  project,
  initialRunId = null,
  onTerminalViewChange,
  onOpenBatch,
  onOpenSettings
}: {
  project: Project
  initialRunId?: string | null
  /** Lets a narrow workspace hide the project list while the terminal owns the screen. */
  onTerminalViewChange?: (active: boolean) => void
  /** Switches to the batch workspace, selecting the group; null opens its list. */
  onOpenBatch?: (groupId: string | null) => void
  /** Opens the global settings page. */
  onOpenSettings?: () => void
}): React.JSX.Element {
  const scripts = useProjectScripts(project.id)
  const runs = (useRuns().data ?? []).filter((r) => r.projectId === project.id)
  const activeRuns = runs.filter((r) => r.status !== 'exited')
  const allGroups = useGroups().data ?? []
  const projectBatchTasks = allGroups.filter((g) =>
    g.steps.some((s: { projectId: string }) => s.projectId === project.id)
  )
  const startScript = useStartScript()

  const [currentTab, setCurrentTab] = useState<ProjectViewTab>(() =>
    initialRunId ? 'terminals' : 'scripts'
  )
  const [filterQuery, setFilterQuery] = useState('')
  const [activeRunId, setActiveRunId] = useState<string | null>(initialRunId)
  const [editorError, setEditorError] = useState<Error | null>(null)
  const [scriptSortOrder, setScriptSortOrder] = useState<ScriptSortOrder>(getStoredScriptSortOrder)

  const handleScriptSortOrderChange = (order: ScriptSortOrder): void => {
    setScriptSortOrder(order)
    try {
      localStorage.setItem(SCRIPT_SORT_STORAGE_KEY, order)
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    onTerminalViewChange?.(currentTab === 'terminals')
    return () => onTerminalViewChange?.(false)
  }, [currentTab, onTerminalViewChange])

  const scriptItems = scripts.data?.scripts ?? []

  const handleStartAll = (): void => {
    scriptItems.forEach((script) => {
      const isAlreadyRunning = runs.some(
        (r) => r.kind === 'script' && r.scriptId === script.id && r.status !== 'exited'
      )
      if (!isAlreadyRunning) {
        startScript.mutate(
          { projectId: project.id, scriptId: script.id },
          {
            onSuccess: (run) => {
              setActiveRunId(run.id)
            }
          }
        )
      }
    })
  }

  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      {/* Modern Project Header */}
      <ProjectHeader
        project={project}
        activeRunsCount={activeRuns.length}
        scripts={scriptItems}
        runs={runs}
        isFetching={scripts.isFetching}
        onRefresh={() => void scripts.refetch()}
        onEditorError={setEditorError}
      />

      {/* 5-Tab Subnav with Search & Quick Start */}
      <ProjectSubnav
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        scriptsCount={scriptItems.length}
        activeTerminalsCount={activeRuns.length}
        tasksCount={projectBatchTasks.length}
        filterQuery={filterQuery}
        onFilterChange={setFilterQuery}
        scriptSortOrder={scriptSortOrder}
        onScriptSortOrderChange={handleScriptSortOrderChange}
        onQuickStart={scriptItems.length > 0 ? handleStartAll : undefined}
        isStarting={startScript.isPending}
      />

      {editorError && (
        <Alert variant="destructive" className="m-4">
          <TriangleAlert />
          <AlertTitle>无法打开编辑器</AlertTitle>
          <AlertDescription>{editorError.message}</AlertDescription>
          <AlertAction>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => setEditorError(null)}
              aria-label="关闭"
            >
              <X />
            </Button>
          </AlertAction>
        </Alert>
      )}

      {/* Tab 1: Scripts View (Pure list view, no split terminal) */}
      {currentTab === 'scripts' && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6">
          <ScriptList
            project={project}
            filterQuery={filterQuery}
            sortOrder={scriptSortOrder}
            onRunStarted={(run) => setActiveRunId(run.id)}
            onViewTerminal={(runId) => {
              setActiveRunId(runId)
              setCurrentTab('terminals')
            }}
            onOpenSettings={() => setCurrentTab('settings')}
          />
        </div>
      )}

      {/* Tab 2: Terminals View (Terminal Panel takes full area) */}
      {currentTab === 'terminals' && (
        <TerminalPanel
          projectId={project.id}
          activeRunId={activeRunId}
          onActiveRunChange={setActiveRunId}
          maximized={true}
          onToggleMaximized={() => setCurrentTab('scripts')}
        />
      )}

      {/* Tab 3: History View */}
      {currentTab === 'history' && (
        <div className="min-h-0 flex-1">
          <ProjectHistoryTab project={project} scripts={scriptItems} />
        </div>
      )}

      {/* Tab 4: Tasks View */}
      {currentTab === 'tasks' && (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6">
          <div className="flex flex-col gap-3">
            <h3 className="font-heading text-base font-semibold text-foreground">
              关联批量任务 ({projectBatchTasks.length})
            </h3>
            <p className="text-xs text-muted-foreground">
              包含此项目脚本的批量任务，可直接启动或停止；编辑步骤请到任务中心。
            </p>
            <ProjectGroupList project={project} onOpenBatch={onOpenBatch} />
          </div>
        </div>
      )}

      {/* Tab 5: Settings View */}
      {currentTab === 'settings' && (
        <div className="min-h-0 flex-1">
          <ProjectSettingsTab
            project={project}
            scripts={scriptItems}
            onOpenBatch={onOpenBatch}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}
    </div>
  )
}
