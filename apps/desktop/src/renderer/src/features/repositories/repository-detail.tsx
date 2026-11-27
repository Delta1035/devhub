import {
  ExternalLink,
  FileCode2,
  GitBranch,
  GitFork,
  Globe2,
  Link2,
  Lock,
  Star,
  Unlink
} from 'lucide-react'
import type { RepositoryDetail as RepositoryDetailData, RepositoryView } from '@devhub/shared'
import { repositoryProviderLabels } from '@devhub/shared'
import { shell } from '@renderer/api'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { EditorButtons } from '@renderer/features/editors/editor-buttons'
import { BoundProjectScripts } from './bound-project-scripts'
import { RepositoryActivity } from './repository-activity'
import { formatRepositoryDate } from './repository-view-model'

interface RepositoryDetailProps {
  detail: RepositoryDetailData
  repository: RepositoryView
  localActions: boolean
  unbinding: boolean
  onClone: () => void
  onBind: () => void
  onUnbind: () => void
  onOpenProject: (projectId: string) => void
  onOpenExternal: (url: string) => void
  onEditorError: (error: Error) => void
}

export function RepositoryDetail({
  detail,
  repository,
  localActions,
  unbinding,
  onClone,
  onBind,
  onUnbind,
  onOpenProject,
  onOpenExternal,
  onEditorError
}: RepositoryDetailProps): React.JSX.Element {
  const source = detail.repository
  const connection = repository.connectionId

  return (
    <article className="min-h-0 flex-1 overflow-y-auto" aria-label={`仓库 ${source.fullName}`}>
      <header className="border-b bg-card/30 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-all font-heading text-lg font-semibold">{source.fullName}</h2>
              <Badge variant="secondary">{repositoryProviderLabels[source.provider]}</Badge>
              <Badge variant={source.private ? 'secondary' : 'outline'}>
                {source.private ? (
                  <Lock data-icon="inline-start" />
                ) : (
                  <Globe2 data-icon="inline-start" />
                )}
                {source.private ? '私有' : '公开'}
              </Badge>
              {source.archived && <Badge variant="secondary">已归档</Badge>}
            </div>
            <p className="mt-2 max-w-3xl text-xs text-muted-foreground">
              {source.description || '暂无仓库描述'}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {localActions && (
              <Button size="sm" variant="outline" onClick={() => onOpenExternal(source.url)}>
                <ExternalLink data-icon="inline-start" /> 浏览器打开
              </Button>
            )}
            {localActions && !detail.binding && (
              <Button size="sm" onClick={onClone}>
                克隆到本地
              </Button>
            )}
            {localActions && !detail.binding && (
              <Button size="sm" variant="outline" onClick={onBind}>
                <Link2 data-icon="inline-start" /> 绑定项目
              </Button>
            )}
          </div>
        </div>
        <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[11px] text-muted-foreground">
          {source.language && (
            <div className="flex items-center gap-1.5">
              <FileCode2 className="size-3.5" />
              {source.language}
            </div>
          )}
          {source.defaultBranch && (
            <div className="flex items-center gap-1.5">
              <GitBranch className="size-3.5" />
              {source.defaultBranch}
            </div>
          )}
          {source.stars !== undefined && (
            <div className="flex items-center gap-1.5">
              <Star className="size-3.5" />
              {source.stars}
            </div>
          )}
          {source.forks !== undefined && (
            <div className="flex items-center gap-1.5">
              <GitFork className="size-3.5" />
              {source.forks}
            </div>
          )}
          <div>更新于 {formatRepositoryDate(source.updatedAt)}</div>
          <div title={connection}>账号 {connection.slice(0, 18)}</div>
        </dl>
      </header>

      <div className="space-y-4 p-4 md:p-5">
        <RepositoryActivity
          workItems={detail.workItems}
          pipelines={detail.pipelines}
          canOpenExternal={localActions}
          onOpenExternal={onOpenExternal}
        />

        <section aria-labelledby="local-binding" className="rounded-xl border bg-card/50 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="local-binding" className="text-sm font-semibold">
                本地绑定
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                绑定后可从此处打开 IDE 或启动项目脚本。
              </p>
            </div>
            {detail.binding && (
              <Button
                size="sm"
                variant="destructive"
                disabled={!localActions || unbinding}
                onClick={onUnbind}
              >
                <Unlink data-icon="inline-start" />
                {unbinding ? '正在解绑…' : '解绑'}
              </Button>
            )}
          </div>
          {detail.binding && detail.project ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-background/60 p-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{detail.project.name}</p>
                  <p
                    className="mt-1 truncate font-mono text-[10px] text-muted-foreground"
                    title={detail.project.path}
                  >
                    {detail.binding.localPath}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {localActions && shell && (
                    <EditorButtons
                      projectId={detail.project.id}
                      projectName={detail.project.name}
                      variant="labeled"
                      onError={onEditorError}
                    />
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenProject(detail.project!.id)}
                  >
                    打开项目
                  </Button>
                </div>
              </div>
              {localActions && shell ? (
                <BoundProjectScripts
                  projectId={detail.project.id}
                  projectName={detail.project.name}
                  onOpenProject={onOpenProject}
                />
              ) : (
                <p className="text-xs text-muted-foreground">
                  远程端仅展示绑定信息，不能控制桌面端脚本。
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed p-5 text-center text-xs text-muted-foreground">
              该仓库尚未绑定本地项目。
              {localActions
                ? '克隆仓库，或选择一个已有项目进行绑定。'
                : '本地绑定操作仅桌面端可用。'}
            </div>
          )}
        </section>
      </div>
    </article>
  )
}
