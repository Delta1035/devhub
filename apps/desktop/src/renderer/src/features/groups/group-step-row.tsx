import { ArrowDown, ArrowUp, X } from 'lucide-react'
import type { Project } from '@devhub/shared'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { useProjectScripts } from '@renderer/features/scripts/use-scripts'
import { cn } from '@renderer/lib/utils'
import { conditionLabels, readyConditionTypes, type DraftStep } from './group-draft'

const selectClass =
  'h-8 min-w-0 rounded-md border bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'
/** Second and third lines share the grid column of the project select. */
const detailRowClass = 'col-start-2 col-span-3 flex flex-wrap items-center gap-x-3 gap-y-2'
/** A label and its control never split across lines. */
const fieldClass = 'flex shrink-0 items-center gap-1.5'
const hintClass = 'text-xs text-muted-foreground'

interface GroupStepRowProps {
  index: number
  step: DraftStep
  projects: Project[]
  isFirst: boolean
  isLast: boolean
  onChange: (step: DraftStep) => void
  onMove: (delta: -1 | 1) => void
  onRemove: () => void
}

export function GroupStepRow({
  index,
  step,
  projects,
  isFirst,
  isLast,
  onChange,
  onMove,
  onRemove
}: GroupStepRowProps): React.JSX.Element {
  const update = (changes: Partial<DraftStep>): void => onChange({ ...step, ...changes })
  const projectKnown = projects.some((project) => project.id === step.projectId)
  const label = `第 ${index + 1} 步`
  const persistent = step.executionKind === 'persistent'
  const waitsForDelay = persistent && step.type === 'delay'

  const timeoutField = (
    <div className={fieldClass}>
      <span className={hintClass}>超时</span>
      <Input
        aria-label={`${label}的超时秒数`}
        className="h-8 w-20"
        inputMode="numeric"
        value={step.timeout}
        onChange={(event) => update({ timeout: event.target.value })}
      />
      <span className={hintClass}>秒</span>
    </div>
  )

  return (
    <li
      className="grid grid-cols-[1.5rem_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 rounded-lg border bg-card p-3"
      aria-label={label}
    >
      <span className="text-center text-xs font-medium text-muted-foreground">{index + 1}</span>
      <select
        aria-label={`${label}的项目`}
        className={cn(selectClass, 'w-full')}
        value={step.projectId}
        onChange={(event) => update({ projectId: event.target.value, scriptId: '' })}
      >
        <option value="" disabled>
          选择项目
        </option>
        {!projectKnown && step.projectId && (
          <option value={step.projectId}>（已移除的项目）</option>
        )}
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      <ScriptSelect
        label={`${label}的脚本`}
        projectId={projectKnown ? step.projectId : ''}
        value={step.scriptId}
        onChange={(scriptId) => update({ scriptId })}
      />
      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={isFirst}
          onClick={() => onMove(-1)}
          aria-label={`上移${label}`}
        >
          <ArrowUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={isLast}
          onClick={() => onMove(1)}
          aria-label={`下移${label}`}
        >
          <ArrowDown />
        </Button>
        <Button variant="ghost" size="icon-xs" onClick={onRemove} aria-label={`删除${label}`}>
          <X />
        </Button>
      </div>

      <div className={detailRowClass}>
        <div className={fieldClass}>
          <span className={hintClass}>任务类型：</span>
          <select
            aria-label={`${label}的任务类型`}
            className={selectClass}
            value={step.executionKind}
            onChange={(event) => {
              if (event.target.value === 'oneShot') {
                update({ executionKind: 'oneShot', legacy: false, type: 'exit' })
              } else if (event.target.value === 'persistent') {
                update({
                  executionKind: 'persistent',
                  legacy: false,
                  type: step.type === 'exit' ? 'output' : step.type
                })
              }
            }}
          >
            <option value="oneShot">一次性任务</option>
            <option value="persistent">持续运行任务</option>
          </select>
        </div>
        {persistent ? (
          <div className={fieldClass}>
            <span className={hintClass}>就绪条件：</span>
            <select
              aria-label={`${label}的就绪条件`}
              className={selectClass}
              value={step.type}
              onChange={(event) => {
                const type = readyConditionTypes.find(
                  (candidate) => candidate === event.target.value
                )
                if (type) update({ type })
              }}
            >
              {readyConditionTypes.map((type) => (
                <option key={type} value={type}>
                  {conditionLabels[type]}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <>
            <span className={hintClass}>退出码为 0 时完成</span>
            {timeoutField}
          </>
        )}
      </div>

      {persistent && (
        <div className={detailRowClass}>
          {step.type === 'output' && (
            <>
              <Input
                aria-label={`${label}等待的文字`}
                className="h-8 min-w-0 flex-1 basis-48"
                placeholder={
                  step.regex
                    ? String.raw`如 Started \w+ in [\d.]+`
                    : '如 Started Application / ready in'
                }
                value={step.text}
                onChange={(event) => update({ text: event.target.value })}
              />
              <label className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  aria-label={`${label}使用正则`}
                  checked={step.regex}
                  onChange={(event) => update({ regex: event.target.checked })}
                />
                正则
              </label>
            </>
          )}
          {step.type === 'port' && (
            <Input
              aria-label={`${label}的端口`}
              className="h-8 w-24"
              inputMode="numeric"
              placeholder="8080"
              value={step.port}
              onChange={(event) => update({ port: event.target.value })}
            />
          )}
          {step.type === 'http' && (
            <Input
              aria-label={`${label}的地址`}
              className="h-8 min-w-0 flex-1 basis-64"
              placeholder="http://localhost:8080/actuator/health"
              value={step.url}
              onChange={(event) => update({ url: event.target.value })}
            />
          )}
          {waitsForDelay ? (
            <div className={fieldClass}>
              <Input
                aria-label={`${label}等待的秒数`}
                className="h-8 w-20"
                inputMode="numeric"
                value={step.seconds}
                onChange={(event) => update({ seconds: event.target.value })}
              />
              <span className={hintClass}>秒</span>
            </div>
          ) : (
            timeoutField
          )}
        </div>
      )}
    </li>
  )
}

interface ScriptSelectProps {
  label: string
  projectId: string
  value: string
  onChange: (scriptId: string) => void
}

/** Lists the scripts detected in the chosen project. */
function ScriptSelect({ label, projectId, value, onChange }: ScriptSelectProps): React.JSX.Element {
  const scripts = useProjectScripts(projectId)
  const items = projectId ? (scripts.data?.scripts ?? []) : []
  const known = items.some((script) => script.id === value)

  return (
    <select
      aria-label={label}
      className={cn(selectClass, 'w-full')}
      value={value}
      disabled={!projectId}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="" disabled>
        {scripts.isPending && projectId ? '读取脚本…' : '选择脚本'}
      </option>
      {!known && value && <option value={value}>{value}（未找到）</option>}
      {items.map((script) => (
        <option key={script.id} value={script.id}>
          {script.name} · {script.source}
        </option>
      ))}
    </select>
  )
}
