import { useState } from 'react'
import { CopyPlus, FolderOpen } from 'lucide-react'
import type { Project, RepositoryView } from '@devhub/shared'
import { shell } from '@renderer/api'
import { Button } from '@renderer/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@renderer/components/ui/dialog'
import { Input } from '@renderer/components/ui/input'
import { Label } from '@renderer/components/ui/label'
import { bindableProjects, cloneDraft } from './repository-view-model'

interface CloneRepositoryDialogProps {
  repository: RepositoryView
  pending: boolean
  onOpenChange: (open: boolean) => void
  onClone: (input: {
    repositoryId: string
    parentDirectory: string
    protocol: 'https' | 'ssh'
  }) => void
}

export function CloneRepositoryDialog({
  repository,
  pending,
  onOpenChange,
  onClone
}: CloneRepositoryDialogProps): React.JSX.Element {
  const [directory, setDirectory] = useState('')
  const [protocol, setProtocol] = useState<'https' | 'ssh'>('https')
  const [error, setError] = useState<string | null>(null)

  const chooseDirectory = async (): Promise<void> => {
    const picked = await shell?.pickDirectory()
    if (picked) {
      setDirectory(picked)
      setError(null)
    }
  }

  const submit = (): void => {
    const result = cloneDraft(repository, directory, protocol)
    if ('error' in result) return setError(result.error)
    setError(null)
    onClone({ repositoryId: repository.id, ...result })
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>克隆仓库</DialogTitle>
          <DialogDescription>
            {repository.fullName} 将克隆到所选目录下的同名文件夹，并自动注册为 DevHub 项目。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="clone-directory">父目录</Label>
            <div className="flex gap-2">
              <Input
                id="clone-directory"
                value={directory}
                onChange={(event) => setDirectory(event.target.value)}
                placeholder="选择或输入本地目录"
                spellCheck={false}
              />
              <Button
                variant="outline"
                onClick={() => void chooseDirectory()}
                aria-label="选择目录"
              >
                <FolderOpen />
              </Button>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="clone-protocol">克隆协议</Label>
            <select
              id="clone-protocol"
              className="h-8 rounded-lg border border-input bg-background px-2.5 text-sm"
              value={protocol}
              onChange={(event) => setProtocol(event.target.value as 'https' | 'ssh')}
            >
              <option value="https">HTTPS（推荐）</option>
              <option value="ssh">SSH</option>
            </select>
            <p className="truncate font-mono text-[10px] text-muted-foreground">
              {protocol === 'https' ? repository.httpsCloneUrl : repository.sshCloneUrl}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button disabled={pending} onClick={submit}>
            <CopyPlus data-icon="inline-start" />
            {pending ? '正在克隆…' : '开始克隆'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface BindRepositoryDialogProps {
  repository: RepositoryView
  projects: Project[]
  repositories: RepositoryView[]
  pending: boolean
  onOpenChange: (open: boolean) => void
  onBind: (input: { repositoryId: string; projectId: string }) => void
}

export function BindRepositoryDialog({
  repository,
  projects,
  repositories,
  pending,
  onOpenChange,
  onBind
}: BindRepositoryDialogProps): React.JSX.Element {
  const available = bindableProjects(projects, repositories, repository.id)
  const [projectId, setProjectId] = useState(available[0]?.id ?? '')

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>绑定已有项目</DialogTitle>
          <DialogDescription>
            将 {repository.fullName} 关联到已注册的本地项目，不会移动或修改项目文件。
          </DialogDescription>
        </DialogHeader>
        {available.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
            没有可绑定的项目。请先在项目工作区添加本地目录。
          </p>
        ) : (
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="bind-project">本地项目</Label>
            <select
              id="bind-project"
              className="h-8 w-full min-w-0 truncate rounded-lg border border-input bg-background px-2.5 text-sm"
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              title={available.find((project) => project.id === projectId)?.path}
            >
              {available.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name} — {project.path}
                </option>
              ))}
            </select>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            disabled={pending || !projectId}
            onClick={() => onBind({ repositoryId: repository.id, projectId })}
          >
            {pending ? '正在绑定…' : '确认绑定'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
