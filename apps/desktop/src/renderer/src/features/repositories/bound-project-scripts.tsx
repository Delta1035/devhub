import { Play, RefreshCw } from 'lucide-react'
import { Button } from '@renderer/components/ui/button'
import { useProjectScripts } from '@renderer/features/scripts/use-scripts'
import { useStartScript } from '@renderer/features/runs/use-runs'
import { toast } from '@renderer/lib/toast'

interface BoundProjectScriptsProps {
  projectId: string
  projectName: string
  onOpenProject: (projectId: string) => void
}

export function BoundProjectScripts({
  projectId,
  projectName,
  onOpenProject
}: BoundProjectScriptsProps): React.JSX.Element {
  const scripts = useProjectScripts(projectId)
  const start = useStartScript()

  const run = (scriptId: string, name: string): void => {
    start.mutate(
      { projectId, scriptId },
      {
        onSuccess: () => {
          toast.success(`已启动 ${projectName} / ${name}`)
          onOpenProject(projectId)
        },
        onError: (error) => toast.error(error.message)
      }
    )
  }

  if (scripts.isPending) return <p className="text-xs text-muted-foreground">正在扫描项目脚本…</p>
  if (scripts.isError) return <p className="text-xs text-destructive">{scripts.error.message}</p>
  if (scripts.data.status !== 'ok' || scripts.data.scripts.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        未发现可运行脚本，可在项目工作区中添加自定义脚本。
      </p>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">共 {scripts.data.scripts.length} 个脚本</p>
        <Button
          size="xs"
          variant="ghost"
          disabled={scripts.isFetching}
          onClick={() => void scripts.refetch()}
        >
          <RefreshCw className={scripts.isFetching ? 'animate-spin' : ''} /> 重新扫描
        </Button>
      </div>
      <ul className="divide-y rounded-lg border">
        {scripts.data.scripts.map((script) => (
          <li key={script.id} className="flex items-center justify-between gap-3 p-2.5">
            <div className="min-w-0">
              <p className="truncate text-xs font-medium">{script.name}</p>
              <p
                className="truncate font-mono text-[10px] text-muted-foreground"
                title={script.command}
              >
                {script.command}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={start.isPending}
              onClick={() => run(script.id, script.name)}
              aria-label={`启动 ${script.name}`}
            >
              <Play data-icon="inline-start" /> 启动
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}
