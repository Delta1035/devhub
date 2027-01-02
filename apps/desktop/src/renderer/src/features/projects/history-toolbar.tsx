import { ArrowDownWideNarrow, ChevronDown } from 'lucide-react'
import {
  runHistoryLimit,
  runHistoryRangeLabels,
  type RunHistoryRange,
  type Script
} from '@devhub/shared'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { cn } from '@renderer/lib/utils'
import type { RunOutcomeCounts, RunStatusFilter } from '@renderer/features/runs/run-record-status'

interface HistoryToolbarProps {
  scripts: Script[]
  selectedScriptId: string
  counts: RunOutcomeCounts
  statusFilter: RunStatusFilter
  rangeFilter: RunHistoryRange
  onScriptSelect: (scriptId: string) => void
  onStatusFilterChange: (filter: RunStatusFilter) => void
  onRangeFilterChange: (range: RunHistoryRange) => void
}

const rangeOptions: RunHistoryRange[] = ['24h', '7d', '30d', 'all']

const activeSegmentClass: Record<RunStatusFilter, string> = {
  all: 'bg-secondary text-foreground',
  success: 'bg-primary/15 text-primary',
  failed: 'bg-destructive/15 text-destructive',
  stopped: 'bg-secondary text-foreground'
}

/** Script picker, outcome filter and time range filter, on one compact line. */
export function HistoryToolbar({
  scripts,
  selectedScriptId,
  counts,
  statusFilter,
  rangeFilter,
  onScriptSelect,
  onStatusFilterChange,
  onRangeFilterChange
}: HistoryToolbarProps): React.JSX.Element {
  const selected = scripts.find((script) => script.id === selectedScriptId)

  const segments: { key: RunStatusFilter; label: string; count: number }[] = [
    { key: 'all', label: '全部', count: counts.total },
    { key: 'success', label: '成功', count: counts.success },
    { key: 'failed', label: '失败', count: counts.failed },
    { key: 'stopped', label: '中止', count: counts.stopped }
  ]

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
      {scripts.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="xs"
              className="max-w-44 gap-1 font-mono text-xs"
              title={`脚本：${selected?.name ?? ''}`}
              aria-label={`选择脚本，当前 ${selected?.name ?? '未选择'}`}
            >
              <span className="truncate">{selected?.name ?? '选择脚本'}</span>
              <ChevronDown className="size-3 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="min-w-48">
            <DropdownMenuLabel>脚本</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={selectedScriptId} onValueChange={onScriptSelect}>
              {scripts.map((script) => (
                <DropdownMenuRadioItem key={script.id} value={script.id} className="font-mono">
                  {script.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <span aria-hidden="true" className="h-4 w-px bg-border" />

      <div role="group" aria-label="按结果筛选" className="flex items-center gap-0.5">
        {segments.map((segment) => (
          <button
            key={segment.key}
            type="button"
            aria-pressed={statusFilter === segment.key}
            onClick={() => onStatusFilterChange(segment.key)}
            className={cn(
              'flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
              statusFilter === segment.key
                ? activeSegmentClass[segment.key]
                : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
            )}
          >
            <span>{segment.label}</span>
            <span className="font-mono text-[10px] opacity-75">{segment.count}</span>
          </button>
        ))}
      </div>

      <span aria-hidden="true" className="h-4 w-px bg-border" />

      <div
        role="group"
        aria-label="按时间范围筛选"
        title={`在每个脚本保留的最近 ${runHistoryLimit} 次运行内按开始时间筛选`}
        className="flex items-center gap-0.5"
      >
        {rangeOptions.map((range) => {
          const label = runHistoryRangeLabels[range]
          return (
            <button
              key={range}
              type="button"
              aria-pressed={rangeFilter === range}
              title={label.full}
              onClick={() => onRangeFilterChange(range)}
              className={cn(
                'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                rangeFilter === range
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
              )}
            >
              {label.short}
            </button>
          )
        })}
      </div>

      <div className="flex-1" />

      <span
        className="flex items-center text-muted-foreground/80"
        title={`按开始时间倒序，每个脚本保留最近 ${runHistoryLimit} 次运行`}
        aria-label="按开始时间倒序"
      >
        <ArrowDownWideNarrow className="size-3.5" />
      </span>
    </div>
  )
}
