import { CheckCircle2, FileCode, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react'
import { Badge } from '@renderer/components/ui/badge'
import { cn } from '@renderer/lib/utils'
import type { ValidationView } from './config-editor-state'

export function ToggleSwitch({
  checked,
  onCheckedChange,
  disabled = false,
  'aria-label': ariaLabel
}: {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  'aria-label': string
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-input'
      )}
    >
      <span
        className={cn(
          'pointer-events-none block size-4 rounded-full bg-background shadow-lg ring-1 ring-foreground/10 transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0'
        )}
      />
    </button>
  )
}

interface ConfigEditorBoxProps {
  fileName: string
  /** Absolute path, shown so the user can find the file outside DevHub. */
  filePath: string
  value: string
  isDirty: boolean
  canUndo: boolean
  readOnly: boolean
  validation: ValidationView
  chips: { name: string; command: string }[]
  onChange: (value: string) => void
  onFormat: () => void
  onUndo: () => void
}

/** The text of `.devhub.yaml` with line numbers, undo / format and the validation result. */
export function ConfigEditorBox({
  fileName,
  filePath,
  value,
  isDirty,
  canUndo,
  readOnly,
  validation,
  chips,
  onChange,
  onFormat,
  onUndo
}: ConfigEditorBoxProps): React.JSX.Element {
  const lineCount = value.split('\n').length
  const rows = Math.max(lineCount, 10)
  const Icon = validation.tone === 'error' ? TriangleAlert : CheckCircle2

  return (
    <div className="space-y-3">
      <div
        data-theme-surface="code-editor"
        className="overflow-hidden rounded-lg border border-terminal-border bg-terminal"
      >
        <div className="flex items-center justify-between gap-2 border-b border-terminal-border bg-terminal-header px-3 py-1.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <FileCode className="size-3.5 shrink-0 text-primary" />
            <span
              className="truncate font-mono text-[11px] font-medium text-foreground"
              title={filePath}
            >
              {fileName}
            </span>
            {isDirty ? (
              <Badge
                variant="secondary"
                className="shrink-0 border-0 bg-terminal-warning/15 text-[10px] text-terminal-warning"
              >
                未保存的更改
              </Badge>
            ) : (
              <Badge
                variant="secondary"
                className="shrink-0 border-0 bg-primary/10 text-[10px] text-primary"
              >
                已保存
              </Badge>
            )}
          </div>
          {!readOnly && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onFormat}
                className="flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
              >
                <Sparkles className="size-3" />
                格式化
              </button>
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                className="flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40"
              >
                <RotateCcw className="size-3" />
                撤销
              </button>
            </div>
          )}
        </div>

        <div className="flex min-h-[220px] font-mono text-xs">
          <div
            aria-hidden
            className="select-none border-r border-terminal-border bg-terminal-gutter px-2.5 py-2 text-right text-[11px] leading-5 text-terminal-muted"
          >
            {Array.from({ length: rows }, (_, index) => (
              <div key={index}>{index + 1}</div>
            ))}
          </div>
          <textarea
            aria-label={`${fileName} 内容`}
            value={value}
            readOnly={readOnly}
            spellCheck={false}
            onChange={(event) => onChange(event.target.value)}
            className="flex-1 resize-none bg-transparent p-2 font-mono leading-5 text-terminal-foreground outline-none selection:bg-primary/20 placeholder:text-muted-foreground"
            rows={rows}
          />
        </div>
      </div>

      <div
        role="status"
        className={cn(
          'flex flex-wrap items-center gap-2 rounded-lg border bg-card/60 p-2.5 text-xs',
          validation.tone === 'error' ? 'border-destructive/40' : 'border-border'
        )}
      >
        <Icon
          className={cn(
            'size-4 shrink-0',
            validation.tone === 'error' ? 'text-destructive' : 'text-primary'
          )}
        />
        <span
          className={cn(
            'min-w-0 break-words font-medium',
            validation.tone === 'error' ? 'text-destructive' : 'text-muted-foreground'
          )}
        >
          {validation.text}
        </span>
        {validation.tone === 'ok' && chips.length > 0 && (
          <>
            <div className="flex-1" />
            <div className="flex max-w-full flex-wrap items-center gap-1.5">
              {chips.map((chip) => (
                <span
                  key={chip.name}
                  className="rounded border border-terminal-border bg-terminal-chip px-2 py-0.5 font-mono text-[11px] text-terminal-info"
                >
                  {chip.name} → {chip.command}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
