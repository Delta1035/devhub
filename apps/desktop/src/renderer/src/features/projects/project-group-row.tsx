import { ExternalLink, Loader2, Play, Square } from 'lucide-react'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'
import type { GroupActions } from './project-group-actions'

interface ProjectGroupRowProps {
  name: string
  mode: 'parallel' | 'serial'
  /** e.g. "共 4 个步骤 · 并行启动 · 前端、后端、数据库" */
  description: string
  actions: GroupActions
  pinned: boolean
  pending: boolean
  onStart: () => void
  onStop: () => void
  /** Absent on clients that cannot switch to the batch workspace. */
  onOpen?: () => void
}

/** One batch task that contains scripts of the project, with the buttons that act on it. */
export function ProjectGroupRow({
  name,
  mode,
  description,
  actions,
  pinned,
  pending,
  onStart,
  onStop,
  onOpen
}: ProjectGroupRowProps): React.JSX.Element {
  return (
    <li
      data-testid="project-group-row"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/80 bg-card/60 p-3.5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-foreground">{name}</span>
          <Badge variant="secondary" className="shrink-0 font-mono text-[10px]">
            {mode === 'parallel' ? '并行启动' : '串行流水线'}
          </Badge>
          {pinned && (
            <Badge
              variant="outline"
              className="shrink-0 border-primary/30 text-[10px] text-primary"
            >
              已置顶
            </Badge>
          )}
        </div>
        <span className="truncate text-xs text-muted-foreground" title={description}>
          {description}
        </span>
        {(actions.progress || actions.lastStatus) && (
          <span
            role="status"
            className={cn('text-[11px]', actions.active ? 'text-success' : 'text-muted-foreground')}
          >
            {actions.progress ?? actions.lastStatus}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {onOpen && (
          <Button
            variant="outline"
            size="sm"
            onClick={onOpen}
            className="h-8 gap-1.5 border-border bg-secondary/60 text-xs text-muted-foreground hover:text-foreground"
          >
            在任务中心打开
            <ExternalLink className="size-3" />
          </Button>
        )}
        {actions.canStart && (
          <Button
            size="sm"
            disabled={pending}
            onClick={onStart}
            aria-label={`启动 ${name}`}
            className="h-8 gap-1 bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90"
          >
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3" />}
            启动
          </Button>
        )}
        {actions.canStop && (
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={onStop}
            aria-label={`停止 ${name}`}
            className="h-8 gap-1 border-destructive/40 px-3 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            {pending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Square className="size-3" />
            )}
            停止
          </Button>
        )}
      </div>
    </li>
  )
}
