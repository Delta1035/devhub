import { useEffect, useRef } from 'react'
import { useStepOutput } from './use-step-output'

/** New output moves the view only while the reader is this close to the newest line. */
const nearBottomPx = 24

/** A step's run output. Follows the newest line until the reader scrolls up. */
export function StepOutputView({ runId }: { runId: string }): React.JSX.Element {
  const text = useStepOutput(runId)
  const box = useRef<HTMLDivElement>(null)
  const follow = useRef(true)

  useEffect(() => {
    if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [text])

  return (
    <div
      ref={box}
      role="region"
      aria-label="步骤输出"
      onScroll={(event) => {
        const element = event.currentTarget
        follow.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < nearBottomPx
      }}
      data-theme-surface="run-log"
      className="max-h-64 min-h-16 overflow-auto whitespace-pre-wrap break-words rounded-md border border-terminal-border bg-terminal p-2.5 font-mono text-[11px] leading-relaxed text-terminal-muted"
    >
      {text || '暂无输出'}
    </div>
  )
}
