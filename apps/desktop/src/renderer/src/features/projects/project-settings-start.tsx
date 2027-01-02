import { useEffect, useState } from 'react'
import { Rocket } from 'lucide-react'
import { projectStartOf, type Project } from '@devhub/shared'
import { access } from '@renderer/api'
import { toast } from '@renderer/lib/toast'
import { terminalPrefs } from '@renderer/features/terminal/terminal-prefs'
import { ToggleSwitch } from './project-settings-editor'
import { usePatchProjectConfig, useProjectConfig } from './use-project-config'

interface ProjectSettingsStartProps {
  project: Project
}

const duplicateOptions = [
  { value: 'error', label: '提示已在运行', hint: '保持现状，不启动新进程' },
  { value: 'restart', label: '停止后重新启动', hint: '先结束正在运行的进程，再启动一次' },
  { value: 'reuse', label: '沿用正在运行的进程', hint: '直接把它当作本次启动的结果' }
] as const

/** How scripts of the project are started; each change is written to `.devhub.yaml` at once. */
export function ProjectSettingsStart({ project }: ProjectSettingsStartProps): React.JSX.Element {
  const config = useProjectConfig(project.id)
  const patch = usePatchProjectConfig()
  // A display preference of this device, so it is not part of the config file.
  const [autoScroll, setAutoScroll] = useState(() => terminalPrefs.autoScroll(project.id))

  useEffect(
    () => terminalPrefs.subscribe(() => setAutoScroll(terminalPrefs.autoScroll(project.id))),
    [project.id]
  )

  const start = config.data?.config ? projectStartOf(config.data.config) : null
  const busy = patch.isPending || !config.data
  const save = (change: Parameters<typeof patch.mutate>[0]['patch']): void => {
    patch.mutate(
      { projectId: project.id, patch: change },
      {
        onSuccess: () => toast.success('已保存到 .devhub.yaml'),
        onError: (error: Error) => toast.error(`保存失败：${error.message}`)
      }
    )
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h4 className="font-heading text-sm font-semibold text-foreground">启动行为</h4>
          <p className="text-xs text-muted-foreground">
            对「{project.name}」的所有脚本生效，保存在{' '}
            <code className="font-mono text-foreground">.devhub.yaml</code> 的{' '}
            <code className="font-mono text-foreground">start</code> 中，立即生效。
          </p>
        </div>

        {config.data?.error && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive"
          >
            配置文件无法读取，请先在「自定义脚本」中修复：{config.data.error}
          </p>
        )}

        <div className="divide-y divide-border rounded-lg border border-border bg-card/60">
          <div className="flex items-center justify-between gap-4 p-3.5">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-medium text-foreground">启动前检查端口占用</span>
              <span className="text-[11px] text-muted-foreground">
                关闭后直接启动：端口被占用时不再提示，也不会结束占用端口的进程
              </span>
            </div>
            <ToggleSwitch
              checked={start?.checkPorts ?? true}
              disabled={busy || !start || !access.manage}
              onCheckedChange={(checked) => save({ start: { checkPorts: checked } })}
              aria-label="启动前检查端口占用"
            />
          </div>

          <div className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-medium text-foreground">脚本已在运行时再次启动</span>
              <span className="text-[11px] text-muted-foreground">
                DevHub
                为每个脚本保留一个运行；批量任务、定时任务或「全部启动」遇到已运行的脚本时按此处理
              </span>
            </div>
            <div className="flex shrink-0 rounded-md border border-border bg-secondary/60 p-0.5">
              {duplicateOptions.map((option) => {
                const selected = (start?.duplicate ?? 'error') === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    title={option.hint}
                    disabled={busy || !start || !access.manage}
                    onClick={() => save({ start: { duplicate: option.value } })}
                    className={`rounded px-2.5 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                      selected
                        ? 'bg-card font-medium text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 p-3.5">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs font-medium text-foreground">自动滚动日志</span>
              <span className="text-[11px] text-muted-foreground">
                新输出到达时跟随到底部；关闭后停留在当前位置。只影响这台设备上的终端显示
              </span>
            </div>
            <ToggleSwitch
              checked={autoScroll}
              onCheckedChange={(checked) => {
                terminalPrefs.setAutoScroll(project.id, checked)
                toast.success(checked ? '已开启自动滚动日志' : '已关闭自动滚动日志')
              }}
              aria-label="自动滚动日志"
            />
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card/60 p-4 text-xs leading-relaxed text-muted-foreground">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <Rocket className="size-4 text-primary" />
          在配置文件中
        </div>
        <pre
          data-theme-surface="code-sample"
          className="mt-2 overflow-x-auto rounded border border-terminal-border bg-terminal p-2.5 font-mono text-[11px] text-terminal-info"
        >
          {`start:
  checkPorts: ${start?.checkPorts ?? true}
  duplicate: ${start?.duplicate ?? 'error'}`}
        </pre>
      </section>
    </div>
  )
}
