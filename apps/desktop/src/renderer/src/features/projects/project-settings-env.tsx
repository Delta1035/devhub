import { useState } from 'react'
import { Plus, Trash2, Variable } from 'lucide-react'
import { envKeySchema, projectEnvOf, type EnvValues, type Project } from '@devhub/shared'
import { access } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { toast } from '@renderer/lib/toast'
import { ToggleSwitch } from './project-settings-editor'
import { usePatchProjectConfig, useProjectConfig } from './use-project-config'

interface ProjectSettingsEnvProps {
  project: Project
}

/**
 * The project-wide variables of `.devhub.yaml` (`env`), injected into every script of the
 * project; each change is saved at once.
 */
export function ProjectSettingsEnv({ project }: ProjectSettingsEnvProps): React.JSX.Element {
  const config = useProjectConfig(project.id)
  const patch = usePatchProjectConfig()
  const [newKey, setNewKey] = useState('')
  const [newValue, setNewValue] = useState('')

  const env = config.data?.config ? projectEnvOf(config.data.config) : null
  const scriptOverrides = config.data?.config
    ? Object.entries(config.data.config.scripts).filter(
        ([, entry]) => entry.env && Object.keys(entry.env).length > 0
      )
    : []
  const readOnly = !access.manage
  const busy = patch.isPending || !env

  const save = (values: EnvValues, inherit?: boolean): void => {
    patch.mutate(
      {
        projectId: project.id,
        patch: { env: { values, ...(inherit !== undefined ? { inherit } : {}) } }
      },
      {
        onSuccess: () => toast.success('已保存到 .devhub.yaml'),
        onError: (error: Error) => toast.error(`保存失败：${error.message}`)
      }
    )
  }

  const handleAdd = (): void => {
    const key = newKey.trim()
    const parsed = envKeySchema.safeParse(key)
    if (!env || !parsed.success) {
      toast.error(
        parsed.success ? '配置文件无法读取' : (parsed.error.issues[0]?.message ?? '变量名无效')
      )
      return
    }
    save({ ...env.values, [key]: newValue })
    setNewKey('')
    setNewValue('')
  }

  const entries = env ? Object.entries(env.values) : []

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h4 className="font-heading text-sm font-semibold text-foreground">环境变量</h4>
          <p className="text-xs text-muted-foreground">
            为「{project.name}」的每个脚本注入这些变量，保存在{' '}
            <code className="font-mono text-foreground">.devhub.yaml</code> 的{' '}
            <code className="font-mono text-foreground">env</code> 中。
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

        <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-card/60 p-3.5">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs font-medium text-foreground">继承系统环境变量</span>
            <span className="text-[11px] text-muted-foreground">
              开启：在系统环境变量基础上追加下列变量，同名覆盖。关闭：只给脚本下列变量，以及启动所需的系统变量（PATH、HOME
              等）
            </span>
          </div>
          <ToggleSwitch
            checked={env?.inherit ?? true}
            disabled={busy || readOnly}
            onCheckedChange={(checked) => env && save(env.values, checked)}
            aria-label="继承系统环境变量"
          />
        </div>
      </section>

      <section className="space-y-3">
        <h4 className="font-heading text-sm font-semibold text-foreground">
          变量列表 ({entries.length})
        </h4>
        <div className="overflow-hidden rounded-lg border border-border bg-card/60">
          <div className="grid grid-cols-12 gap-2 border-b border-border bg-secondary/30 px-3.5 py-2 text-[11px] font-semibold text-muted-foreground">
            <span className="col-span-5">变量名 (KEY)</span>
            <span className="col-span-6">变量值 (VALUE)</span>
            <span className="col-span-1 text-right">操作</span>
          </div>

          {entries.length === 0 ? (
            <p className="px-3.5 py-6 text-center text-xs text-muted-foreground">
              还没有项目级环境变量
            </p>
          ) : (
            <div className="divide-y divide-border">
              {entries.map(([key, value]) => (
                <div
                  key={key}
                  className="grid grid-cols-12 items-center gap-2 px-3.5 py-2.5 text-xs"
                >
                  <div className="col-span-5 flex items-center gap-1.5">
                    <Variable className="size-3.5 shrink-0 text-primary" />
                    <code className="font-mono font-medium text-foreground">{key}</code>
                  </div>
                  <div className="col-span-6">
                    <code className="block truncate font-mono text-muted-foreground" title={value}>
                      {value === '' ? '（空）' : value}
                    </code>
                  </div>
                  <div className="col-span-1 flex justify-end">
                    {!readOnly && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        disabled={busy}
                        onClick={() => {
                          save(
                            Object.fromEntries(
                              Object.entries(env?.values ?? {}).filter(([name]) => name !== key)
                            )
                          )
                          toast.info(`已移除变量 ${key}`)
                        }}
                        className="text-muted-foreground hover:text-destructive"
                        title="删除变量"
                        aria-label={`删除 ${key}`}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!readOnly && (
            <div className="flex flex-col gap-2 border-t border-border bg-secondary/15 p-3 sm:flex-row sm:items-center">
              <Input
                value={newKey}
                onChange={(event) => setNewKey(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') handleAdd()
                }}
                placeholder="变量名 (如 API_BASE)"
                aria-label="新变量名"
                className="h-8 flex-1 border-border bg-background font-mono text-xs"
              />
              <Input
                value={newValue}
                onChange={(event) => setNewValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') handleAdd()
                }}
                placeholder="变量值 (如 https://api.dev)"
                aria-label="新变量值"
                className="h-8 flex-1 border-border bg-background font-mono text-xs"
              />
              <Button
                size="sm"
                disabled={busy || newKey.trim() === ''}
                onClick={handleAdd}
                className="h-8 shrink-0 gap-1 bg-primary px-3 text-xs text-primary-foreground hover:bg-primary/90"
              >
                <Plus className="size-3.5" />
                添加
              </Button>
            </div>
          )}
        </div>

        {scriptOverrides.length > 0 && (
          <p className="text-[11px] text-muted-foreground">
            脚本级覆盖（在该脚本的 <code className="font-mono">env</code> 中，优先于项目级）：
            {scriptOverrides
              .map(([name, entry]) => `${name} → ${Object.keys(entry.env ?? {}).join('、')}`)
              .join('；')}
          </p>
        )}
      </section>
    </div>
  )
}
