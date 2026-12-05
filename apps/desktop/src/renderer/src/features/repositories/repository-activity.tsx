import { CircleDot, ExternalLink, GitMerge, GitPullRequest, Workflow } from 'lucide-react'
import type { Pipeline, WorkItem } from '@devhub/shared'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { formatRepositoryDate, pipelineVariant, workItemLabel } from './repository-view-model'

interface RepositoryActivityProps {
  workItems: WorkItem[]
  pipelines: Pipeline[]
  canOpenExternal: boolean
  onOpenExternal: (url: string) => void
}

const reasonLabels: Record<WorkItem['reason'], string> = {
  assigned: '分配给我',
  authored: '我创建的',
  review_requested: '请求我评审'
}

const stateLabels: Record<WorkItem['state'], string> = {
  open: '进行中',
  closed: '已关闭',
  merged: '已合并'
}

const pipelineLabels: Record<Pipeline['status'], string> = {
  created: '已创建',
  waiting_for_resource: '等待资源',
  preparing: '准备中',
  pending: '等待中',
  running: '运行中',
  success: '成功',
  failed: '失败',
  canceled: '已取消',
  skipped: '已跳过',
  manual: '手动触发'
}

export function RepositoryActivity({
  workItems,
  pipelines,
  canOpenExternal,
  onOpenExternal
}: RepositoryActivityProps): React.JSX.Element {
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section aria-labelledby="repository-work-items" className="rounded-xl border bg-card/50 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3
            id="repository-work-items"
            className="flex items-center gap-1.5 text-sm font-semibold"
          >
            <CircleDot className="size-4 text-primary" /> 工作项{' '}
            <span className="text-muted-foreground">({workItems.length})</span>
          </h3>
        </div>
        {workItems.length === 0 ? (
          <Empty text="暂无分配给您的 Issue 或合并请求" />
        ) : (
          <ul className="space-y-2">
            {workItems.map((item) => (
              <li key={item.id} className="rounded-lg border bg-background/60 p-2.5">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 text-muted-foreground">
                    {item.kind === 'issue' ? (
                      <CircleDot className="size-3.5" />
                    ) : item.kind === 'pull_request' ? (
                      <GitPullRequest className="size-3.5" />
                    ) : (
                      <GitMerge className="size-3.5" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    {canOpenExternal ? (
                      <button
                        type="button"
                        className="line-clamp-2 text-left text-xs font-medium hover:text-primary hover:underline"
                        onClick={() => onOpenExternal(item.url)}
                      >
                        {item.title}
                      </button>
                    ) : (
                      <p className="line-clamp-2 text-xs font-medium">{item.title}</p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      <Badge variant="outline" className="px-1.5 text-[9px]">
                        #{item.number} {workItemLabel(item.kind)}
                      </Badge>
                      <span>{reasonLabels[item.reason]}</span>
                      <span>·</span>
                      <span>{stateLabels[item.state]}</span>
                    </div>
                  </div>
                  {canOpenExternal && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`打开 ${item.title}`}
                      onClick={() => onOpenExternal(item.url)}
                    >
                      <ExternalLink />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="repository-pipelines" className="rounded-xl border bg-card/50 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 id="repository-pipelines" className="flex items-center gap-1.5 text-sm font-semibold">
            <Workflow className="size-4 text-primary" /> Pipeline{' '}
            <span className="text-muted-foreground">({pipelines.length})</span>
          </h3>
        </div>
        {pipelines.length === 0 ? (
          <Empty text="当前服务商未提供 Pipeline 或暂无运行记录" />
        ) : (
          <ul className="space-y-2">
            {pipelines.map((pipeline) => (
              <li
                key={pipeline.id}
                className="flex items-center justify-between gap-3 rounded-lg border bg-background/60 p-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{pipeline.ref}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    更新于 {formatRepositoryDate(pipeline.updatedAt)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge variant={pipelineVariant(pipeline.status)} className="text-[9px]">
                    {pipelineLabels[pipeline.status]}
                  </Badge>
                  {canOpenExternal && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`打开 Pipeline ${pipeline.ref}`}
                      onClick={() => onOpenExternal(pipeline.url)}
                    >
                      <ExternalLink />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function Empty({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="flex min-h-28 items-center justify-center rounded-lg border border-dashed px-4 text-center text-[11px] text-muted-foreground">
      {text}
    </div>
  )
}
