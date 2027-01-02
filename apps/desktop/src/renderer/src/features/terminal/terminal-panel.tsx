import { lazy, Suspense, useState } from 'react'
import { Check, Copy, Eraser, Maximize2, Minimize2, Search, SquareTerminal, X } from 'lucide-react'
import type { Run } from '@devhub/shared'
import { access } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { healthLabels, useHealthOf } from '@renderer/features/runs/use-run-health'
import { useRuns } from '@renderer/features/runs/use-runs'
import { cn } from '@renderer/lib/utils'
import { ExitedTerminalDropdown } from './exited-terminal-dropdown'
import { NewTerminalButton } from './new-terminal-button'
import { TerminalCommandBar } from './terminal-command-bar'
import { getTerminalSession } from './terminal-sessions'
import { useResizableHeight } from './use-resizable-height'
import { useCloseRun } from './use-shells'

// xterm is a third of the app's code; a project without runs (and the web app's first paint)
// does without it.
const RunTerminal = lazy(() =>
  import('./run-terminal').then(({ RunTerminal }) => ({ default: RunTerminal }))
)

interface TerminalPanelProps {
  projectId: string
  /** Tab to show; falls back to the most recently started run. */
  activeRunId: string | null
  onActiveRunChange: (runId: string) => void
  /** Fills the whole detail area, hiding the script list. */
  maximized: boolean
  onToggleMaximized: () => void
}

export function TerminalPanel({
  projectId,
  activeRunId,
  onActiveRunChange,
  maximized,
  onToggleMaximized
}: TerminalPanelProps): React.JSX.Element {
  const { height, startResize } = useResizableHeight('devhub.terminalHeight', 280, 120)
  const closeRun = useCloseRun()
  const [error, setError] = useState<Error | null>(null)
  const [copied, setCopied] = useState(false)
  const [terminalSearchOpen, setTerminalSearchOpen] = useState(false)
  const [terminalSearchTerm, setTerminalSearchTerm] = useState('')
  const runs = (useRuns().data ?? [])
    .filter((run) => run.projectId === projectId)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  const active = runs.find((run) => run.id === activeRunId) ?? runs.at(-1)

  // Separate active/visible tabs from folded exited tabs:
  // Visible tabs: all running sessions, plus the active session if it happens to be exited
  const visibleRuns = runs.filter((run) => run.status !== 'exited' || run.id === active?.id)
  // Folded exited tabs: exited sessions not currently selected
  const exitedRuns = runs.filter((run) => run.status === 'exited' && run.id !== active?.id)
  const activeCount = runs.filter((run) => run.status !== 'exited').length

  const handleClearTerminal = (): void => {
    if (active) {
      try {
        getTerminalSession(active.id, active.projectId).terminal.clear()
      } catch {
        // Ignore if session not mounted yet
      }
    }
  }

  const handleCopyTerminal = (): void => {
    if (active) {
      try {
        const session = getTerminalSession(active.id, active.projectId)
        let text = session.terminal.getSelection()
        if (!text) {
          session.terminal.selectAll()
          text = session.terminal.getSelection()
          session.terminal.clearSelection()
        }
        if (text) {
          navigator.clipboard.writeText(text).catch(() => undefined)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }
      } catch {
        // Ignore if session not mounted yet
      }
    }
  }

  return (
    <section
      className={cn(
        'flex flex-col border-t border-border/80 bg-background',
        maximized ? 'min-h-0 flex-1' : 'shrink-0'
      )}
      style={maximized ? undefined : { height }}
    >
      {!maximized && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="拖动调整终端高度"
          onPointerDown={startResize}
          className="h-1 shrink-0 cursor-row-resize touch-none hover:bg-ring/40"
        />
      )}
      <header
        className="flex shrink-0 items-center gap-1 border-b border-border/80 bg-muted/20 px-3 py-1"
        // Double-clicking empty space in the tab bar toggles maximize, as in VS Code.
        onDoubleClick={(event) => {
          if (!(event.target as HTMLElement).closest('button')) onToggleMaximized()
        }}
      >
        <SquareTerminal className="mr-1 size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
          {runs.length === 0 && <span className="text-sm font-medium">终端</span>}
          {visibleRuns.map((run) => (
            <RunTab
              key={run.id}
              run={run}
              selected={run.id === active?.id}
              closing={closeRun.isPending && closeRun.variables?.id === run.id}
              onSelect={() => onActiveRunChange(run.id)}
              onClose={() => closeRun.mutate(run, { onError: setError })}
            />
          ))}
          {/* Folded closed / dead sessions dropdown */}
          <ExitedTerminalDropdown exitedRuns={exitedRuns} onSelectRun={onActiveRunChange} />
        </div>
        {access.terminal && (
          <NewTerminalButton
            projectId={projectId}
            onStarted={(run) => onActiveRunChange(run.id)}
            onError={setError}
          />
        )}
        <div className="flex-1" />
        {activeCount > 0 && (
          <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline-block">
            {activeCount} 个运行中
            {runs.length > activeCount ? ` · ${runs.length - activeCount} 个待启动` : ''}
          </span>
        )}
        {active && (
          <>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={handleClearTerminal}
              title="清屏"
              aria-label="清屏"
            >
              <Eraser className="size-3.5 text-muted-foreground" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={handleCopyTerminal}
              title={copied ? '已复制终端内容' : '复制终端内容'}
              aria-label="复制终端内容"
            >
              {copied ? (
                <Check className="size-3.5 text-primary" />
              ) : (
                <Copy className="size-3.5 text-muted-foreground" />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              title="在终端中查找"
              aria-label="在终端中查找"
              onClick={() => setTerminalSearchOpen(!terminalSearchOpen)}
            >
              <Search
                className={cn(
                  'size-3.5',
                  terminalSearchOpen ? 'text-primary' : 'text-muted-foreground'
                )}
              />
            </Button>
          </>
        )}
        {error && (
          <p className="flex min-w-0 items-center gap-1 text-xs text-destructive">
            <span className="truncate" title={error.message}>
              {error.message}
            </span>
            <Button variant="ghost" size="icon-xs" onClick={() => setError(null)} aria-label="关闭">
              <X className="size-3" />
            </Button>
          </p>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onToggleMaximized}
          title={maximized ? '还原终端面板' : '最大化终端面板'}
          aria-label={maximized ? '还原终端面板' : '最大化终端面板'}
        >
          {maximized ? <Minimize2 /> : <Maximize2 />}
        </Button>
      </header>
      {terminalSearchOpen && (
        <div
          data-theme-surface="terminal-search-bar"
          className="flex items-center gap-2 border-b border-terminal-border bg-terminal-header px-3 py-1.5 text-xs"
        >
          <Search className="size-3.5 text-muted-foreground shrink-0" />
          <input
            type="text"
            value={terminalSearchTerm}
            onChange={(e) => setTerminalSearchTerm(e.target.value)}
            placeholder="在终端日志中搜索..."
            className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
            autoFocus
          />
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setTerminalSearchOpen(false)}
            aria-label="关闭搜索"
          >
            <X className="size-3" />
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 p-2">
        {active ? (
          <Suspense>
            <RunTerminal
              key={active.id}
              runId={active.id}
              projectId={active.projectId}
              acceptsInput={active.status !== 'exited'}
            />
          </Suspense>
        ) : (
          <p className="flex h-full items-center justify-center text-sm text-muted-foreground">
            运行脚本，或点击「+」新建终端
          </p>
        )}
      </div>
      {/* Interactive Command Line Bar at the bottom */}
      <TerminalCommandBar activeRun={active} />
    </section>
  )
}

interface RunTabProps {
  run: Run
  selected: boolean
  closing: boolean
  onSelect: () => void
  onClose: () => void
}

function RunTab({ run, selected, closing, onSelect, onClose }: RunTabProps): React.JSX.Element {
  const exited = run.status === 'exited'
  const failed = exited && !run.stopped && run.exitCode !== 0
  // A shell can be closed any time (that ends it); a script only once it has exited, so a
  // running server is never stopped by a stray click on a tab.
  const closable = exited || run.kind === 'shell'
  const health = useHealthOf(run.status === 'running' ? run.id : undefined)

  return (
    <div
      className={cn(
        'flex shrink-0 items-center rounded-md border text-sm transition-colors',
        selected ? 'border-border/80 bg-card shadow-xs' : 'border-transparent hover:bg-muted/60'
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? 'true' : undefined}
        className={cn(
          'flex items-center gap-1.5 rounded-md px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring',
          exited && 'text-muted-foreground'
        )}
      >
        <span
          aria-hidden="true"
          title={health ? `${healthLabels[health.state]}（${health.target}）` : undefined}
          className={cn(
            'size-2 rounded-full',
            run.status === 'running' && 'bg-success',
            health?.state === 'starting' && 'bg-warning',
            health?.state === 'unhealthy' && 'bg-destructive',
            run.status === 'stopping' && 'animate-pulse bg-warning',
            exited && (failed ? 'bg-destructive' : 'bg-muted-foreground/40')
          )}
        />
        {run.title}
      </button>
      {closable && (
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onClose}
          disabled={closing}
          title={exited ? '关闭' : '关闭（结束该终端及其中运行的命令）'}
          aria-label={`关闭 ${run.title}`}
        >
          <X className="size-3" />
        </Button>
      )}
    </div>
  )
}
