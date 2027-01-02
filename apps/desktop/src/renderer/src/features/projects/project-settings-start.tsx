import { useEffect, useState } from 'react'
import { Rocket } from 'lucide-react'
import {
  defaultSettings,
  projectStartOf,
  resolveStartBehavior,
  startBehaviorOf,
  type DuplicatePolicy,
  type Project,
  type ProjectStart,
  type ProjectStartPatch
} from '@devhub/shared'
import { access } from '@renderer/api'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { useSettings } from '@renderer/features/settings/use-settings'
import { toast } from '@renderer/lib/toast'
import { terminalPrefs } from '@renderer/features/terminal/terminal-prefs'
import { ToggleSwitch } from './project-settings-editor'
import { usePatchProjectConfig, useProjectConfig } from './use-project-config'

interface ProjectSettingsStartProps {
  project: Project
}

const duplicateOptions: { value: DuplicatePolicy; label: string; hint: string }[] = [
  { value: 'error', label: '提示已在运行', hint: '保持现状，不启动新进程' },
  { value: 'restart', label: '停止后重新启动', hint: '先结束正在运行的进程，再启动一次' },
  { value: 'reuse', label: '沿用正在运行的进程', hint: '直接把它当作本次启动的结果' }
]

/** What the project's config file will look like after these changes. */
function startSample(overrides: ProjectStart): string {
  const lines = Object.entries(overrides).map(([key, value]) => `  ${key}: ${value}`)
  return lines.length === 0
    ? '# 没有覆盖：启动行为完全来自「设置 → 进程」'
    : `start:\n${lines.join('\n')}`
}

/**
 * How scripts of this project are started. The machine-wide settings are the default and each
 * change here is written to `.devhub.yaml`, so the file only records what this project does
 * differently (ADR 0042).
 */
export function ProjectSettingsStart({ project }: ProjectSettingsStartProps): React.JSX.Element {
  const settings = useSettings()
  const config = useProjectConfig(project.id)
  const patch = usePatchProjectConfig()
  // A display preference of this device, so it is not part of the config file.
  const [autoScroll, setAutoScroll] = useState(() => terminalPrefs.autoScroll(project.id))

  useEffect(
    () => terminalPrefs.subscribe(() => setAutoScroll(terminalPrefs.autoScroll(project.id))),
    [project.id]
  )

  const overrides = config.data?.config ? projectStartOf(config.data.config) : {}
  const defaults = startBehaviorOf(settings.data ?? defaultSettings)
  const behavior = resolveStartBehavior(defaults, overrides)
  const busy = patch.isPending || !config.data || settings.isPending
  // An unreadable config file cannot be patched, so its switches stay where they are.
  const editable = access.manage && !busy && !!config.data?.config

  const save = (change: ProjectStartPatch): void => {
    patch.mutate(
      { projectId: project.id, patch: { start: change } },
      {
        onSuccess: () => toast.success('已保存到 .devhub.yaml'),
        onError: (error: Error) => toast.error(`保存失败：${error.message}`)
      }
    )
  }

  const follow = (field: keyof ProjectStart): string =>
    overrides[field] === undefined ? '跟随设置' : '本项目覆盖'

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h4 className="font-heading text-sm font-semibold text-foreground">启动行为</h4>
          <p className="text-xs text-muted-foreground">
            对「{project.name}」的所有脚本生效。默认与「设置 → 进程」一致，这里的改动会写进{' '}
            <code className="font-mono text-foreground">.devhub.yaml</code> 的{' '}
            <code className="font-mono text-foreground">start</code> 并立即生效。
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

        {!access.manage && (
          <p className="text-[11px] text-muted-foreground">
            远程客户端只能查看：启动行为改变的是本机如何启动进程，请在桌面端修改。
          </p>
        )}

        <div className="divide-y divide-border rounded-lg border border-border bg-card/60">
          <div className="flex items-center justify-between gap-4 p-3.5">
            <div className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                启动前检查端口占用
                <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                  {follow('checkPorts')}
                </Badge>
              </span>
              <span className="text-[11px] text-muted-foreground">
                关闭后直接启动：端口被占用时不再提示，也不会结束占用端口的进程。设置里的默认值是
                {defaults.checkPorts ? '检查' : '跳过'}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {overrides.checkPorts !== undefined && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!editable}
                  onClick={() => save({ checkPorts: null })}
                  aria-label="启动前检查端口占用恢复跟随设置"
                  className="h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  跟随设置
                </Button>
              )}
              <ToggleSwitch
                checked={behavior.checkPorts}
                disabled={!editable}
                onCheckedChange={(checked) => save({ checkPorts: checked })}
                aria-label="启动前检查端口占用"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                脚本已在运行时再次启动
                <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                  {follow('duplicate')}
                </Badge>
              </span>
              <span className="text-[11px] text-muted-foreground">
                DevHub
                为每个脚本保留一个运行；批量任务、定时任务或「全部启动」遇到已运行的脚本时按此处理。设置里的默认值是
                {duplicateOptions.find((option) => option.value === defaults.duplicate)?.label}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {overrides.duplicate !== undefined && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!editable}
                  onClick={() => save({ duplicate: null })}
                  aria-label="脚本已在运行时再次启动恢复跟随设置"
                  className="h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  跟随设置
                </Button>
              )}
              <div className="flex rounded-md border border-border bg-secondary/60 p-0.5">
                {duplicateOptions.map((option) => {
                  const selected = behavior.duplicate === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selected}
                      title={option.hint}
                      disabled={!editable}
                      onClick={() => save({ duplicate: option.value })}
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
          {startSample(overrides)}
        </pre>
      </section>
    </div>
  )
}
