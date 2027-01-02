import { useState } from 'react'
import { Check, ChevronDown, ChevronUp, Copy, Maximize2, Minimize2, ScrollText } from 'lucide-react'
import type { Group, GroupRunState, Project, Run } from '@devhub/shared'
import { Button } from '@renderer/components/ui/button'
import { cn } from '@renderer/lib/utils'

interface GroupOutputPanelProps {
  group: Group
  state: GroupRunState | undefined
  projects: Project[]
  runs: Run[]
  /** Fills the whole detail area; the caller hides what would otherwise sit above. */
  maximized: boolean
  onToggleMaximized: () => void
}

interface LogEntry {
  id: string
  time: string
  stepTag?: string
  text: string
  type: 'info' | 'success' | 'danger' | 'muted'
}

const COLLAPSED_STORAGE_KEY = 'devhub.groupOutput.collapsed'

/** Collapsing is a layout preference, so it survives switching tasks and restarting. */
function readStoredCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1'
  } catch {
    // Storage can be blocked; the panel then simply starts expanded.
    return false
  }
}

export function GroupOutputPanel({
  group,
  state,
  projects,
  runs,
  maximized,
  onToggleMaximized
}: GroupOutputPanelProps): React.JSX.Element {
  const [collapsed, setCollapsed] = useState(readStoredCollapsed)
  const [onlyFailures, setOnlyFailures] = useState(false)
  const [copied, setCopied] = useState(false)
  // Maximizing shows the output whatever the collapsed preference is.
  const open = maximized || !collapsed

  // Construct synthetic timeline logs from steps and run states
  const logs: LogEntry[] = []

  if (state) {
    state.steps.forEach((stepProg, idx) => {
      const stepDef = group.steps.find((s) => s.id === stepProg.stepId)
      const project = projects.find((p) => p.id === stepDef?.projectId)
      const run = stepProg.runId ? runs.find((r) => r.id === stepProg.runId) : undefined
      const scriptName =
        run?.title ??
        (stepDef?.scriptId
          ? stepDef.scriptId.slice(stepDef.scriptId.indexOf(':') + 1)
          : `步骤 ${idx + 1}`)
      const projName = project?.name ?? '项目'
      const tag = `[${idx + 1}/${group.steps.length}]`
      const time = run?.startedAt
        ? new Date(run.startedAt).toLocaleTimeString('zh-CN', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          })
        : '--:--:--'

      if (stepProg.state === 'running') {
        logs.push({
          id: `${stepProg.stepId}-start`,
          time,
          stepTag: tag,
          text: `${projName} · ${scriptName} → 启动中...`,
          type: 'info'
        })
      } else if (stepProg.state === 'done') {
        logs.push({
          id: `${stepProg.stepId}-done`,
          time,
          stepTag: tag,
          text: `✓ ${projName} · ${scriptName} 条件已满足就绪`,
          type: 'success'
        })
      } else if (stepProg.state === 'failed') {
        logs.push({
          id: `${stepProg.stepId}-fail`,
          time,
          stepTag: tag,
          text: `✗ ${projName} · ${scriptName} 失败: ${stepProg.message ?? '异常退出'}`,
          type: 'danger'
        })
      } else if (stepProg.state === 'cancelled') {
        logs.push({
          id: `${stepProg.stepId}-cancel`,
          time,
          stepTag: tag,
          text: `⊘ ${projName} · ${scriptName} 已取消执行`,
          type: 'muted'
        })
      }
    })
  }

  const displayedLogs = onlyFailures ? logs.filter((l) => l.type === 'danger') : logs

  const handleCopy = async (): Promise<void> => {
    const textToCopy = displayedLogs
      .map((l) => `${l.time} ${l.stepTag ? l.stepTag + ' ' : ''}${l.text}`)
      .join('\n')
    await navigator.clipboard.writeText(textToCopy)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const toggleCollapsed = (): void => {
    const next = !collapsed
    setCollapsed(next)
    try {
      localStorage.setItem(COLLAPSED_STORAGE_KEY, next ? '1' : '0')
    } catch {
      // Storage can be blocked; the panel then stays collapsed for this session only.
    }
  }

  return (
    <div
      data-theme-surface="group-output"
      className={cn(
        'flex flex-col border-t border-terminal-border bg-terminal',
        maximized ? 'min-h-0 flex-1' : 'shrink-0'
      )}
    >
      {/* Header */}
      <div
        className={cn(
          'flex h-8 items-center gap-2 bg-terminal-header px-4 text-xs md:px-6',
          open && 'border-b border-terminal-border'
        )}
      >
        <ScrollText className="size-3 text-muted-foreground" />
        <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          任务输出
        </span>

        <div className="flex-1" />

        {open && (
          <>
            <button
              type="button"
              onClick={() => setOnlyFailures(!onlyFailures)}
              className={cn(
                'rounded px-2 py-0.5 text-[11px] transition-colors',
                onlyFailures
                  ? 'bg-destructive/20 text-destructive font-medium'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              仅看失败
            </button>

            <Button
              size="icon-xs"
              variant="ghost"
              onClick={handleCopy}
              disabled={displayedLogs.length === 0}
              title="复制输出"
              aria-label="复制输出"
              className="text-muted-foreground hover:text-foreground"
            >
              {copied ? <Check className="size-3 text-accent" /> : <Copy className="size-3" />}
            </Button>
          </>
        )}

        {!maximized && (
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={toggleCollapsed}
            title={collapsed ? '展开任务输出' : '收起任务输出'}
            aria-label={collapsed ? '展开任务输出' : '收起任务输出'}
            aria-expanded={!collapsed}
            className="text-muted-foreground hover:text-foreground"
          >
            {collapsed ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
          </Button>
        )}

        <Button
          size="icon-xs"
          variant="ghost"
          onClick={onToggleMaximized}
          title={maximized ? '还原任务输出' : '全屏显示任务输出'}
          aria-label={maximized ? '还原任务输出' : '全屏显示任务输出'}
          className="text-muted-foreground hover:text-foreground"
        >
          {maximized ? <Minimize2 className="size-3" /> : <Maximize2 className="size-3" />}
        </Button>
      </div>

      {/* Content */}
      {open && (
        <div
          className={cn(
            'overflow-y-auto p-3 font-mono text-[11px] leading-relaxed md:px-6',
            maximized ? 'min-h-0 flex-1' : 'max-h-48 min-h-24'
          )}
        >
          {displayedLogs.length === 0 ? (
            <p className="py-4 text-center text-xs text-terminal-muted/60">
              {onlyFailures ? '暂无失败日志' : '任务启动后，各步骤的输出状态将在此处实时汇聚'}
            </p>
          ) : (
            <div className="space-y-1">
              {displayedLogs.map((log) => (
                <div key={log.id} className="flex items-start gap-2">
                  <span className="shrink-0 text-terminal-muted/50">{log.time}</span>
                  {log.stepTag && (
                    <span className="shrink-0 text-terminal-muted">{log.stepTag}</span>
                  )}
                  <span
                    className={cn(
                      'break-all',
                      log.type === 'success' && 'text-success',
                      log.type === 'danger' && 'text-destructive font-medium',
                      log.type === 'info' && 'text-info',
                      log.type === 'muted' && 'text-terminal-muted'
                    )}
                  >
                    {log.text}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
