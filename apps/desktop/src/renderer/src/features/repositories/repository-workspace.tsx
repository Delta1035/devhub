import { useState } from 'react'
import {
  CircleCheck,
  FolderGit2,
  GitPullRequest,
  Link2,
  RefreshCw,
  ShieldCheck
} from 'lucide-react'
import type { RepositoryConnectionInput } from '@devhub/shared'
import { shell } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import { toast } from '@renderer/lib/toast'
import { BindRepositoryDialog, CloneRepositoryDialog } from './repository-dialogs'
import { ConnectRepositoryDialog } from './connect-repository-dialog'
import { ConnectionManager } from './connection-manager'
import { RepositoryDetail } from './repository-detail'
import { RepositoryListPanel } from './repository-list-panel'
import {
  useBindRepository,
  useCloneRepository,
  useConnectRepository,
  useDisconnectRepository,
  useRepositories,
  useRepositoryConnections,
  useRepositoryDetail,
  useRepositoryEventsSync,
  useRepositoryWorkItems,
  useSyncRepository,
  useUnbindRepository
} from './use-repositories'
import { useProjects } from '@renderer/features/projects/use-projects'
import {
  collectionViewState,
  emptyRepositoryQuery,
  repositoryDetailViewState,
  repositoryListViewState,
  repositoryOverview,
  selectRepositories
} from './repository-view-model'

interface RepositoryWorkspaceProps {
  narrow: boolean
  onOpenProject: (projectId: string) => void
}

export function RepositoryWorkspace({
  narrow,
  onOpenProject
}: RepositoryWorkspaceProps): React.JSX.Element {
  useRepositoryEventsSync()
  const [query, setQuery] = useState(emptyRepositoryQuery)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [cloning, setCloning] = useState(false)
  const [binding, setBinding] = useState(false)
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null)
  const [editorError, setEditorError] = useState<Error | null>(null)
  const localActions = shell !== null
  const connections = useRepositoryConnections()
  const repositories = useRepositories(query)
  const allRepositoriesQuery = useRepositories(emptyRepositoryQuery)
  const workItems = useRepositoryWorkItems()
  const projects = useProjects()
  const connect = useConnectRepository()
  const disconnect = useDisconnectRepository()
  const sync = useSyncRepository()
  const clone = useCloneRepository()
  const bind = useBindRepository()
  const unbind = useUnbindRepository()

  const allRepositories = selectRepositories(repositories.data ?? [], query)
  const selected =
    allRepositories.find((repository) => repository.id === selectedId) ?? allRepositories[0]
  const detail = useRepositoryDetail(selected?.id ?? null)
  const overview = repositoryOverview(
    connections.data ?? [],
    allRepositoriesQuery.data ?? [],
    workItems.data ?? []
  )
  const connectionState = collectionViewState(
    connections.data?.length ?? 0,
    connections.isPending,
    connections.isError
  )
  const listState = repositoryListViewState({
    visibleRepositoryCount: allRepositories.length,
    totalRepositoryCount: allRepositoriesQuery.data?.length ?? 0,
    connectionCount: connections.data?.length ?? 0,
    pending: repositories.isPending || connections.isPending || allRepositoriesQuery.isPending,
    error: repositories.isError || connections.isError || allRepositoriesQuery.isError
  })
  const detailState = repositoryDetailViewState({
    repositorySelected: Boolean(selected),
    repositoriesPending: listState === 'loading',
    detailAvailable: Boolean(detail.data),
    detailError: detail.isError
  })
  const refreshing =
    repositories.isFetching ||
    connections.isFetching ||
    allRepositoriesQuery.isFetching ||
    workItems.isFetching

  const onQueryChange = (next: typeof query): void => setQuery(next)
  const showError = (error: Error): void => {
    toast.error(error.message)
  }
  const openExternal = (url: string): void => {
    if (!shell) {
      toast.info('远程端无法打开桌面端浏览器')
      return
    }
    shell.openExternal(url).catch(showError)
  }

  const syncAccount = (connectionId: string): void => {
    setSyncingId(connectionId)
    sync.mutate(connectionId, {
      onSuccess: () => toast.success('仓库与待办已同步'),
      onError: showError,
      onSettled: () => setSyncingId(null)
    })
  }

  const disconnectAccount = (connectionId: string): void => {
    const account = connections.data?.find((connection) => connection.id === connectionId)
    if (!window.confirm(`断开 ${account?.accountLogin ?? '此账号'}？已同步的仓库数据将被移除。`))
      return
    setDisconnectingId(connectionId)
    disconnect.mutate(connectionId, {
      onSuccess: () => toast.success('账号已断开'),
      onError: showError,
      onSettled: () => setDisconnectingId(null)
    })
  }

  const handleConnect = (input: RepositoryConnectionInput): void => {
    connect.mutate(input, {
      onSuccess: (connection) => {
        setConnecting(false)
        toast.success(`已连接 ${connection.accountLogin}`)
      },
      onError: showError
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
      <header className="shrink-0 border-b bg-card/60 px-4 py-3.5 md:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-heading text-lg font-semibold tracking-tight">仓库管理器</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              集中查看代码仓库、协作待办与流水线，衔接本地项目。
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={() => {
              void repositories.refetch()
              void connections.refetch()
              void allRepositoriesQuery.refetch()
              void workItems.refetch()
            }}
          >
            <RefreshCw className={refreshing ? 'animate-spin' : ''} data-icon="inline-start" /> 刷新
          </Button>
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-2">
          <OverviewItem icon={<Link2 />} label="账号连接" value={overview.connectionCount} />
          <OverviewItem icon={<FolderGit2 />} label="仓库" value={overview.repositoryCount} />
          <OverviewItem icon={<GitPullRequest />} label="待办" value={overview.pendingCount} />
        </dl>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
        <div className="mx-auto flex max-w-[100rem] flex-col gap-4">
          {!localActions && (
            <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
              远程查看模式：可浏览仓库、工作项和 Pipeline；令牌、克隆、绑定、IDE
              与脚本控制仅在桌面端可用。
            </div>
          )}
          {(connections.isError || repositories.isError || workItems.isError) && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
            >
              {(connections.error ?? repositories.error ?? workItems.error)?.message}
            </div>
          )}
          {editorError && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
            >
              {editorError.message}
            </div>
          )}
          <ConnectionManager
            connections={connections.data ?? []}
            state={connectionState}
            canManage={localActions}
            connecting={connect.isPending}
            syncingId={syncingId}
            disconnectingId={disconnectingId}
            onConnect={() => setConnecting(true)}
            onSync={syncAccount}
            onDisconnect={disconnectAccount}
          />

          <div
            className={
              narrow
                ? 'flex flex-col overflow-hidden rounded-xl border bg-card/20'
                : 'flex min-h-[32rem] flex-col overflow-hidden rounded-xl border bg-card/20 sm:flex-row'
            }
          >
            <RepositoryListPanel
              repositories={allRepositories}
              connections={connections.data ?? []}
              query={query}
              selectedId={selected?.id ?? null}
              state={listState}
              onQueryChange={onQueryChange}
              onSelect={setSelectedId}
            />
            <section aria-label="仓库详情" className="flex min-h-0 min-w-0 flex-1 flex-col">
              {detailState === 'ready' && selected && detail.data ? (
                <RepositoryDetail
                  key={selected.id}
                  repository={selected}
                  detail={detail.data}
                  localActions={localActions}
                  unbinding={unbind.isPending}
                  onClone={() => setCloning(true)}
                  onBind={() => setBinding(true)}
                  onUnbind={() => {
                    if (!window.confirm(`解除 ${selected.fullName} 的本地项目绑定？`)) return
                    unbind.mutate(selected.id, {
                      onSuccess: () => toast.success('已解除本地绑定'),
                      onError: showError
                    })
                  }}
                  onOpenProject={onOpenProject}
                  onOpenExternal={openExternal}
                  onEditorError={setEditorError}
                />
              ) : detailState === 'loading' ? (
                <div className="flex flex-1 items-center justify-center p-12 text-sm text-muted-foreground">
                  <RefreshCw className="mr-2 size-4 animate-spin" />
                  正在加载仓库详情…
                </div>
              ) : detailState === 'error' && detail.error ? (
                <div
                  role="alert"
                  className="flex flex-1 items-center justify-center p-8 text-center text-sm text-destructive"
                >
                  {detail.error.message}
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
                  <FolderGit2 className="size-9 text-muted-foreground/40" />
                  <p className="text-sm font-medium">
                    {listState === 'empty-connections'
                      ? '连接账号后查看仓库'
                      : listState === 'empty-filter'
                        ? '没有符合当前条件的仓库'
                        : listState === 'empty-repositories'
                          ? '已连接的账号中暂无仓库'
                          : '选择一个仓库'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {listState === 'empty-connections'
                      ? '连接 GitHub、Gitee、GitLab 或自建 Gogs / Gitea 实例后开始使用。'
                      : listState === 'empty-filter'
                        ? '调整搜索或筛选条件后重试。'
                        : '查看基本信息、工作项、Pipeline 和本地绑定。'}
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      {connecting && (
        <ConnectRepositoryDialog
          open
          pending={connect.isPending}
          onOpenChange={setConnecting}
          onConnect={handleConnect}
          onOpenExternal={openExternal}
        />
      )}
      {cloning && selected && (
        <CloneRepositoryDialog
          repository={selected}
          pending={clone.isPending}
          onOpenChange={setCloning}
          onClone={(input) =>
            clone.mutate(input, {
              onSuccess: (repository) => {
                setCloning(false)
                setQuery(emptyRepositoryQuery)
                setSelectedId(repository.id)
                toast.success('克隆完成，已注册本地项目')
              },
              onError: showError
            })
          }
        />
      )}
      {binding && selected && (
        <BindRepositoryDialog
          repository={selected}
          projects={projects.data ?? []}
          repositories={allRepositoriesQuery.data ?? []}
          pending={bind.isPending}
          onOpenChange={setBinding}
          onBind={(input) =>
            bind.mutate(input, {
              onSuccess: () => {
                setBinding(false)
                toast.success('已绑定本地项目')
              },
              onError: showError
            })
          }
        />
      )}
    </div>
  )
}

function OverviewItem({
  icon,
  label,
  value
}: {
  icon: React.ReactNode
  label: string
  value: number
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-background/60 px-2.5 py-2">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary [&_svg]:size-3.5">
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="truncate text-[10px] text-muted-foreground">{label}</dt>
        <dd className="text-sm font-semibold tabular-nums">{value}</dd>
      </div>
      <CircleCheck className="ml-auto hidden size-3 text-success/70 sm:block" />
    </div>
  )
}
