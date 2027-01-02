import { Plus, Workflow } from 'lucide-react'
import { useQueries } from '@tanstack/react-query'
import type { Group, GroupStep, Project } from '@devhub/shared'
import { access, api } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { useActiveGroups } from '@renderer/features/groups/use-active-groups'
import {
  useGroupStates,
  useGroups,
  useStartGroup,
  useStopGroup
} from '@renderer/features/groups/use-groups'
import { projectScriptsKey } from '@renderer/features/scripts/use-scripts'
import { toast } from '@renderer/lib/toast'
import { groupActions } from './project-group-actions'
import { ProjectGroupRow } from './project-group-row'

interface ProjectGroupListProps {
  project: Project
  /** Switches to the batch workspace, selecting the group; null opens the list itself. */
  onOpenBatch?: (groupId: string | null) => void
}

/** The batch tasks that contain scripts of the project, each with start / stop / open. */
export function ProjectGroupList({
  project,
  onOpenBatch
}: ProjectGroupListProps): React.JSX.Element {
  const groups = (useGroups().data ?? []).filter((group) =>
    group.steps.some((step) => step.projectId === project.id)
  )
  const states = useGroupStates().data
  const active = useActiveGroups()
  const start = useStartGroup()
  const stop = useStopGroup()

  // Steps may come from other projects; name their scripts instead of showing ids.
  const projectIds = [
    ...new Set(groups.flatMap((group) => group.steps.map((step) => step.projectId)))
  ]
  const scripts = useQueries({
    queries: projectIds.map((projectId) => ({
      queryKey: projectScriptsKey(projectId),
      queryFn: () => api.listScripts(projectId),
      staleTime: 30_000
    }))
  })
  const scriptName = (step: GroupStep): string => {
    const found = scripts[projectIds.indexOf(step.projectId)]?.data?.scripts
    return found?.find((script) => script.id === step.scriptId)?.name ?? step.scriptId
  }
  const pending = start.isPending || stop.isPending

  const describe = (group: Group): string =>
    [`共 ${group.steps.length} 个步骤`, group.steps.map(scriptName).join('、')].join(' · ')

  const handleStart = (group: Group): void => {
    start.mutate(group.id, {
      onSuccess: () => toast.success(`已启动批量任务：${group.name}`),
      onError: (error: Error) => toast.error(`启动失败：${error.message}`)
    })
  }

  const handleStop = (group: Group): void => {
    stop.mutate(group.id, {
      onSuccess: () => toast.success(`已停止批量任务：${group.name}`),
      onError: (error: Error) => toast.error(`停止失败：${error.message}`)
    })
  }

  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/80 p-12 text-center">
        <Workflow className="mb-2 size-8 text-muted-foreground/40" />
        <p className="mb-3 text-xs text-muted-foreground">暂无包含此项目脚本的批量任务</p>
        {onOpenBatch && access.manage && (
          <Button
            size="sm"
            onClick={() => onOpenBatch(null)}
            className="h-8 gap-1 bg-primary text-xs text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="size-3.5" />
            新建批量任务
          </Button>
        )}
      </div>
    )
  }

  return (
    <ul className="flex flex-col gap-2">
      {groups.map((group) => (
        <ProjectGroupRow
          key={group.id}
          name={group.name}
          mode={group.mode}
          description={describe(group)}
          actions={groupActions(
            active.find((entry) => entry.groupId === group.id),
            states?.find((state) => state.groupId === group.id),
            access.manage
          )}
          pinned={Boolean(group.pinnedAt)}
          pending={pending}
          onStart={() => handleStart(group)}
          onStop={() => handleStop(group)}
          onOpen={onOpenBatch ? () => onOpenBatch(group.id) : undefined}
        />
      ))}
    </ul>
  )
}
