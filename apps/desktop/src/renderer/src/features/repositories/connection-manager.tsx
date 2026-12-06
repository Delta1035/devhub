import { GitFork, Link2, Plus, RefreshCw, Unlink } from 'lucide-react'
import type { RepositoryConnection } from '@devhub/shared'
import { repositoryProviderLabels } from '@devhub/shared'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { formatRepositoryDate } from './repository-view-model'
import type { CollectionViewState } from './repository-view-model'

interface ConnectionManagerProps {
  connections: RepositoryConnection[]
  state: CollectionViewState
  canManage: boolean
  connecting: boolean
  syncingId: string | null
  disconnectingId: string | null
  onConnect: () => void
  onSync: (connectionId: string) => void
  onDisconnect: (connectionId: string) => void
}

export function ConnectionManager({
  connections,
  state,
  canManage,
  connecting,
  syncingId,
  disconnectingId,
  onConnect,
  onSync,
  onDisconnect
}: ConnectionManagerProps): React.JSX.Element {
  return (
    <section
      aria-labelledby="repository-connections"
      className="rounded-xl border bg-card/60 p-4 shadow-xs"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 id="repository-connections" className="text-sm font-semibold">
            账号连接
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            令牌仅保存在桌面端，不会发送给远程客户端。
          </p>
        </div>
        {canManage && (
          <Button size="sm" variant="outline" onClick={onConnect} disabled={connecting}>
            <Plus data-icon="inline-start" /> 连接账号
          </Button>
        )}
      </div>
      {state === 'loading' ? (
        <div className="flex items-center justify-center rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
          <RefreshCw className="mr-2 size-4 animate-spin" />
          正在加载账号连接…
        </div>
      ) : state === 'error' ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-xs text-destructive">
          账号连接加载失败
        </div>
      ) : state === 'empty' ? (
        <div className="flex items-center gap-3 rounded-lg border border-dashed p-4 text-xs text-muted-foreground">
          <GitFork className="size-5 shrink-0" />
          连接 GitHub、Gitee、GitLab 或自建 Gogs / Gitea 实例后，即可集中查看仓库和待办。
        </div>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {connections.map((connection) => (
            <li key={connection.id} className="rounded-lg border bg-background/60 p-3">
              <div className="flex items-start gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Link2 className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-xs font-semibold">
                      {connection.accountName ?? connection.accountLogin}
                    </span>
                    <Badge variant="secondary" className="px-1.5 text-[10px]">
                      {repositoryProviderLabels[connection.provider]}
                    </Badge>
                  </div>
                  <p
                    className="mt-1 truncate font-mono text-[10px] text-muted-foreground"
                    title={connection.baseUrl}
                  >
                    {connection.baseUrl}
                  </p>
                </div>
              </div>
              {connection.lastError && (
                <p className="mt-2 text-[11px] text-destructive">{connection.lastError}</p>
              )}
              <div className="mt-3 flex items-center justify-between border-t pt-2">
                <span className="text-[10px] text-muted-foreground">
                  {connection.lastSyncedAt
                    ? `同步于 ${formatRepositoryDate(connection.lastSyncedAt)}`
                    : '尚未同步'}
                </span>
                <div className="flex gap-1">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`同步 ${connection.accountLogin}`}
                    title="同步"
                    disabled={syncingId === connection.id}
                    onClick={() => onSync(connection.id)}
                  >
                    <RefreshCw className={syncingId === connection.id ? 'animate-spin' : ''} />
                  </Button>
                  {canManage && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`断开 ${connection.accountLogin}`}
                      title="断开连接"
                      disabled={disconnectingId === connection.id}
                      onClick={() => onDisconnect(connection.id)}
                    >
                      <Unlink />
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
