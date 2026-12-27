import { createElement } from 'react'
import { ArrowLeft, Copy, Save, Trash2 } from 'lucide-react'
import type { PromptView, PromptVariable } from '@devhub/shared'
import { Button } from '@renderer/components/ui/button'
import { Input } from '@renderer/components/ui/input'
import type { PromptController } from './prompt-controller'
import { renderPromptPreview, type PromptDraft } from './prompt-draft'
import { parsePromptMarkdown, type MarkdownNode } from './markdown-preview'

interface PromptEditorProps {
  draft: PromptDraft
  row?: PromptView
  values: Record<string, string>
  saving: boolean
  secretWarning: boolean
  staleDraft: boolean
  narrow: boolean
  controller: PromptController
  onBack: () => void
  onOpenProject: (id: string) => void
}

function renderNode(node: MarkdownNode, index: number): React.ReactNode {
  return createElement(node.tag, { key: index }, node.text, node.children?.map(renderNode))
}

export function PromptEditor({
  draft,
  row,
  values,
  saving,
  secretWarning,
  staleDraft,
  narrow,
  controller,
  onBack,
  onOpenProject
}: PromptEditorProps): React.JSX.Element {
  const change = (patch: Partial<PromptDraft>): void => controller.patchDraft(patch)
  const updateVariable = (index: number, patch: Partial<PromptVariable>): void =>
    change({
      variables: draft.variables.map((variable, i) =>
        i === index ? { ...variable, ...patch } : variable
      )
    })
  const rendered = renderPromptPreview(draft, values)
  return (
    <section className="min-h-0 min-w-0 flex-1 overflow-auto">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        {narrow && (
          <Button variant="ghost" size="icon" aria-label="返回列表" onClick={onBack}>
            <ArrowLeft className="size-4" />
          </Button>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{draft.title || '新提示词'}</p>
          <p className="text-xs text-muted-foreground">编辑、预览并填写变量</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={saving}
          onClick={() => void controller.copy()}
        >
          <Copy className="size-4" />
          复制
        </Button>
        <Button size="sm" disabled={saving || staleDraft} onClick={() => void controller.save()}>
          <Save className="size-4" />
          保存
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={saving || staleDraft}
          aria-label="删除提示词"
          onClick={() => {
            if (window.confirm('确定删除此提示词？')) void controller.remove()
          }}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
      <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
        {staleDraft && (
          <div
            role="alert"
            className="rounded-md border border-amber-500 bg-amber-500/10 p-3 text-sm"
          >
            <p>提示词已在本机或同步后发生变化。当前草稿不会被覆盖，请先复制需要保留的内容。</p>
            <Button
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => {
                if (window.confirm('放弃当前草稿并加载最新版本？')) controller.discardDraft()
              }}
            >
              放弃草稿并加载最新
            </Button>
          </div>
        )}
        {secretWarning && (
          <div
            role="alert"
            className="rounded-md border border-amber-500 bg-amber-500/10 p-3 text-sm"
          >
            <p>正文或变量默认值可能包含凭据，请检查后再保存。</p>
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="outline" onClick={controller.dismissWarning}>
                返回检查
              </Button>
              <Button size="sm" onClick={() => void controller.save(true)}>
                仍然保存
              </Button>
            </div>
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-xs font-medium">
            标题
            <Input
              aria-label="标题"
              value={draft.title}
              onChange={(event) => change({ title: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-xs font-medium">
            类型
            <Input
              aria-label="类型"
              list="prompt-types"
              value={draft.type}
              onChange={(event) => change({ type: event.target.value })}
            />
            <datalist id="prompt-types">
              {['generate', 'review', 'debug', 'explain', 'plan', 'other'].map((type) => (
                <option key={type} value={type} />
              ))}
            </datalist>
          </label>
          <label className="space-y-1 text-xs font-medium md:col-span-2">
            描述
            <Input
              aria-label="描述"
              value={draft.description ?? ''}
              onChange={(event) => change({ description: event.target.value })}
            />
          </label>
          <label className="space-y-1 text-xs font-medium">
            标签（逗号分隔）
            <Input
              aria-label="编辑标签"
              value={draft.tags}
              onChange={(event) => change({ tags: event.target.value })}
            />
          </label>
          <label className="flex items-end gap-2 pb-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={draft.favorite}
              onChange={(event) => change({ favorite: event.target.checked })}
            />
            收藏
          </label>
          <label className="space-y-1 text-xs font-medium">
            范围
            <select
              aria-label="范围"
              className="h-9 w-full rounded-md border border-input bg-background px-2"
              value={draft.scopeKind}
              onChange={(event) =>
                change({ scopeKind: event.target.value === 'repository' ? 'repository' : 'global' })
              }
            >
              <option value="global">全局</option>
              <option value="repository">仓库</option>
            </select>
          </label>
          {draft.scopeKind === 'repository' && (
            <label className="space-y-1 text-xs font-medium">
              仓库地址或标识
              <Input
                aria-label="仓库地址或标识"
                placeholder="github.com/team/repo"
                value={draft.repositoryKey}
                onChange={(event) => change({ repositoryKey: event.target.value })}
              />
            </label>
          )}
        </div>
        {draft.scopeKind === 'repository' &&
          row &&
          (row.projects.length ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              本机项目：
              {row.projects.map((project) => (
                <Button
                  key={project.id}
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenProject(project.id)}
                >
                  {project.name}
                </Button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              此仓库尚未绑定本机项目，仍可浏览和复制。
            </p>
          ))}
        <div className="grid gap-4 lg:grid-cols-2">
          <label className="space-y-1 text-xs font-medium">
            Markdown 正文
            <textarea
              aria-label="Markdown 正文"
              className="min-h-64 w-full rounded-md border border-input bg-background p-3 font-mono text-sm"
              value={draft.body}
              onChange={(event) => change({ body: event.target.value })}
            />
          </label>
          <div className="space-y-1">
            <p className="text-xs font-medium">Markdown 预览</p>
            <div
              aria-label="Markdown 预览"
              className="min-h-64 space-y-2 overflow-auto rounded-md border border-border bg-muted/20 p-3 text-sm [&_h1]:text-xl [&_h2]:text-lg [&_pre]:overflow-auto [&_pre]:rounded [&_pre]:bg-muted [&_pre]:p-2 [&_ul]:list-disc [&_ul]:pl-5"
            >
              {parsePromptMarkdown(draft.body).map(renderNode)}
            </div>
          </div>
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">变量</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                change({
                  variables: [...draft.variables, { name: '', label: '', required: false }]
                })
              }
            >
              添加变量
            </Button>
          </div>
          {draft.variables.map((variable, index) => (
            <div
              key={index}
              className="grid gap-2 rounded-md border border-border p-3 md:grid-cols-4"
            >
              <Input
                aria-label={`变量 ${index + 1} 名称`}
                placeholder="名称"
                value={variable.name}
                onChange={(event) => updateVariable(index, { name: event.target.value })}
              />
              <Input
                aria-label={`变量 ${index + 1} 标签`}
                placeholder="显示标签"
                value={variable.label ?? ''}
                onChange={(event) => updateVariable(index, { label: event.target.value })}
              />
              <Input
                aria-label={`变量 ${index + 1} 默认值`}
                placeholder="默认值"
                value={variable.default ?? ''}
                onChange={(event) => updateVariable(index, { default: event.target.value })}
              />
              <div className="flex items-center gap-2 text-xs">
                <label>
                  <input
                    type="checkbox"
                    checked={variable.required}
                    onChange={(event) => updateVariable(index, { required: event.target.checked })}
                  />{' '}
                  必填
                </label>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    change({ variables: draft.variables.filter((_, i) => i !== index) })
                  }
                >
                  删除
                </Button>
              </div>
              <Input
                className="md:col-span-4"
                aria-label={`变量 ${index + 1} 描述`}
                placeholder="变量说明（可选）"
                value={variable.description ?? ''}
                onChange={(event) => updateVariable(index, { description: event.target.value })}
              />
              <Input
                className="md:col-span-4"
                aria-label={`填写变量 ${variable.name || index + 1}`}
                placeholder={`填写 ${variable.label || variable.name || '变量'}`}
                value={values[variable.name] ?? ''}
                onChange={(event) => controller.setValue(variable.name, event.target.value)}
              />
            </div>
          ))}
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium">渲染结果</p>
          <pre
            aria-label="渲染结果"
            className="min-h-20 whitespace-pre-wrap rounded-md border border-border bg-muted/20 p-3 text-xs"
          >
            {rendered.error ? `请检查变量：${rendered.error}` : rendered.text}
          </pre>
        </div>
      </div>
    </section>
  )
}
