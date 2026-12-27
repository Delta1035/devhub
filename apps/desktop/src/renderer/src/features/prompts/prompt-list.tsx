import { Plus, Star } from 'lucide-react'
import type { PromptQuery, PromptView } from '@devhub/shared'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'

interface PromptListProps {
  rows: PromptView[]
  allRows: PromptView[]
  query: PromptQuery
  selectedId: string | null
  onQuery: (query: PromptQuery) => void
  onSelect: (id: string) => void
  onCreate: () => void
}

export function PromptList({
  rows,
  allRows,
  query,
  selectedId,
  onQuery,
  onSelect,
  onCreate
}: PromptListProps): React.JSX.Element {
  const types = [...new Set(allRows.map(({ document }) => document.type))].sort()
  const tags = [...new Set(allRows.flatMap(({ document }) => document.tags))].sort()
  const repositories = [
    ...new Set(
      allRows.flatMap(({ document }) =>
        document.scope.kind === 'repository' ? [document.scope.repositoryKey] : []
      )
    )
  ].sort()
  const set = (patch: Partial<PromptQuery>): void => onQuery({ ...query, ...patch })
  const selectClass = 'h-8 w-full rounded-md border border-input bg-background px-2 text-xs'
  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="space-y-3 border-b border-border p-4 md:w-48 md:shrink-0 md:border-r md:border-b-0">
        <p className="text-xs font-semibold text-muted-foreground">筛选</p>
        <Input
          aria-label="搜索提示词"
          placeholder="搜索标题、正文、标签"
          value={query.search ?? ''}
          onChange={(event) => set({ search: event.target.value })}
        />
        <select
          aria-label="任务类型"
          className={selectClass}
          value={query.type ?? ''}
          onChange={(event) => set({ type: event.target.value })}
        >
          <option value="">所有类型</option>
          {types.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <select
          aria-label="关联仓库"
          className={selectClass}
          value={query.repositoryKey ?? ''}
          onChange={(event) => set({ repositoryKey: event.target.value })}
        >
          <option value="">所有仓库</option>
          {repositories.map((key) => (
            <option key={key} value={key}>
              {key}
            </option>
          ))}
        </select>
        <select
          aria-label="标签"
          className={selectClass}
          value={query.tag ?? ''}
          onChange={(event) => set({ tag: event.target.value })}
        >
          <option value="">所有标签</option>
          {tags.map((tag) => (
            <option key={tag} value={tag}>
              {tag}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={query.favorite === true}
            onChange={(event) => set({ favorite: event.target.checked ? true : undefined })}
          />
          仅收藏
        </label>
      </aside>
      <section className="flex min-h-0 flex-1 flex-col md:w-64 md:flex-none md:border-r md:border-border">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-semibold">提示词</p>
            <p className="text-xs text-muted-foreground">{rows.length} 条</p>
          </div>
          <Button size="sm" onClick={onCreate}>
            <Plus className="size-4" />
            新建
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-2">
          {rows.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">
              没有匹配的提示词，试试调整筛选或新建。
            </p>
          )}
          {rows.map(({ document, lastUsedAt }) => (
            <button
              key={document.id}
              type="button"
              onClick={() => onSelect(document.id)}
              aria-current={selectedId === document.id ? 'true' : undefined}
              className={`mb-1 w-full rounded-md border p-3 text-left ${selectedId === document.id ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-muted'}`}
            >
              <span className="flex items-center gap-2 text-sm font-medium">
                {document.title || '未命名提示词'}
                {document.favorite && <Star className="size-3 fill-current text-amber-500" />}
              </span>
              <span className="mt-1 block truncate text-xs text-muted-foreground">
                {document.description || document.type}
              </span>
              {lastUsedAt && (
                <span className="mt-1 block text-[10px] text-muted-foreground">
                  最近使用 {new Date(lastUsedAt).toLocaleDateString()}
                </span>
              )}
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
