import { Archive, FolderCheck, FolderKanban, RefreshCw, Search, Star, X } from 'lucide-react'
import type { RepositoryConnection, RepositoryQuery, RepositoryView } from '@devhub/shared'
import { repositoryProviderLabels } from '@devhub/shared'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import { cn } from '@renderer/lib/utils'
import { formatRepositoryDate, type RepositoryListViewState } from './repository-view-model'

const selectClassName =
  'h-8 rounded-lg border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

interface RepositoryListPanelProps {
  repositories: RepositoryView[]
  connections: RepositoryConnection[]
  query: RepositoryQuery
  selectedId: string | null
  state: RepositoryListViewState
  onQueryChange: (query: RepositoryQuery) => void
  onSelect: (repositoryId: string) => void
}

export function RepositoryListPanel({
  repositories,
  connections,
  query,
  selectedId,
  state,
  onQueryChange,
  onSelect
}: RepositoryListPanelProps): React.JSX.Element {
  const set = (patch: Partial<RepositoryQuery>): void => onQueryChange({ ...query, ...patch })

  return (
    <section
      aria-label="仓库列表"
      className="flex min-h-0 w-full flex-col border-b border-border bg-card/30 sm:min-h-0 sm:border-b-0 sm:border-r lg:w-[22rem] lg:shrink-0"
    >
      <div className="shrink-0 space-y-2 border-b border-border/70 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
          <Input
            value={query.search ?? ''}
            onChange={(event) => set({ search: event.target.value })}
            className="pl-8"
            placeholder="搜索仓库、描述或语言"
            aria-label="搜索仓库"
          />
          {query.search && (
            <Button
              size="icon-xs"
              variant="ghost"
              className="absolute top-1 right-1"
              aria-label="清空搜索"
              onClick={() => set({ search: '' })}
            >
              <X />
            </Button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <select
            className={selectClassName}
            aria-label="筛选账号"
            value={query.connectionId ?? ''}
            onChange={(event) => set({ connectionId: event.target.value || undefined })}
          >
            <option value="">全部账号</option>
            {connections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.accountLogin}
              </option>
            ))}
          </select>
          <select
            className={selectClassName}
            aria-label="仓库排序"
            value={query.sort}
            onChange={(event) => set({ sort: event.target.value as RepositoryQuery['sort'] })}
          >
            <option value="updated">最近更新</option>
            <option value="name">按名称</option>
            <option value="created">最近创建</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-1" aria-label="仓库状态筛选">
          {(
            [
              ['all', '全部'],
              ['bound', '已绑定'],
              ['unbound', '未绑定'],
              ['archived', '已归档']
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={query.filter === value}
              onClick={() => set({ filter: value })}
              className={cn(
                'rounded-md px-2 py-1 text-[11px] transition-colors',
                query.filter === value
                  ? 'bg-primary/10 font-semibold text-primary'
                  : 'text-muted-foreground hover:bg-muted'
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-muted-foreground">
          {state === 'loading'
            ? '正在加载…'
            : state === 'error'
              ? '加载失败'
              : `${repositories.length} 个仓库`}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {state === 'loading' ? (
          <div className="flex h-40 items-center justify-center text-xs text-muted-foreground">
            <RefreshCw className="mr-2 size-4 animate-spin" />
            正在加载仓库…
          </div>
        ) : state === 'error' ? (
          <div className="flex h-40 items-center justify-center px-4 text-center text-xs text-destructive">
            仓库列表加载失败
          </div>
        ) : state !== 'ready' ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 px-4 text-center text-xs text-muted-foreground">
            <FolderKanban className="size-6 opacity-50" />
            {state === 'empty-connections'
              ? '连接账号后显示仓库'
              : state === 'empty-filter'
                ? '没有符合当前条件的仓库'
                : '已连接的账号中暂无仓库'}
          </div>
        ) : (
          <ul className="space-y-1.5">
            {repositories.map((repository) => (
              <li key={repository.id}>
                <button
                  type="button"
                  aria-current={selectedId === repository.id ? 'true' : undefined}
                  onClick={() => onSelect(repository.id)}
                  className={cn(
                    'w-full rounded-lg border p-3 text-left transition-colors',
                    selectedId === repository.id
                      ? 'border-primary/40 bg-primary/5'
                      : 'border-transparent hover:border-border hover:bg-muted/50'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold" title={repository.fullName}>
                        {repository.name}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                        {repository.namespace}
                      </p>
                    </div>
                    {repository.archived ? (
                      <Archive className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : repository.binding ? (
                      <FolderCheck className="size-3.5 shrink-0 text-success" />
                    ) : null}
                  </div>
                  <p className="mt-2 line-clamp-2 min-h-8 text-[11px] leading-4 text-muted-foreground">
                    {repository.description || '暂无描述'}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary" className="px-1.5 text-[9px]">
                      {repositoryProviderLabels[repository.provider]}
                    </Badge>
                    {repository.language && (
                      <span className="text-[10px] text-muted-foreground">
                        {repository.language}
                      </span>
                    )}
                    {repository.stars !== undefined && (
                      <span className="ml-auto flex items-center gap-0.5 text-[10px] text-muted-foreground">
                        <Star className="size-2.5" />
                        {repository.stars}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[9px] text-muted-foreground/80">
                    更新于 {formatRepositoryDate(repository.updatedAt)}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
