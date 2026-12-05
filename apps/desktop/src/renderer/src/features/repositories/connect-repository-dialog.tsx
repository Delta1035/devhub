import { useState } from 'react'
import { KeyRound, Plus } from 'lucide-react'
import {
  repositoryDefaultBaseUrls,
  repositoryProviderLabels,
  type RepositoryConnectionInput,
  type RepositoryProvider
} from '@devhub/shared'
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
import { repositoryConnectionDraft } from './repository-view-model'

const selectClassName =
  'h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

interface ConnectRepositoryDialogProps {
  open: boolean
  pending: boolean
  onOpenChange: (open: boolean) => void
  onConnect: (input: RepositoryConnectionInput) => void
}

export function ConnectRepositoryDialog({
  open,
  pending,
  onOpenChange,
  onConnect
}: ConnectRepositoryDialogProps): React.JSX.Element {
  const [provider, setProvider] = useState<RepositoryProvider>('github')
  const [baseUrl, setBaseUrl] = useState(repositoryDefaultBaseUrls.github)
  const [token, setToken] = useState('')
  const [error, setError] = useState<string | null>(null)

  const changeProvider = (next: RepositoryProvider): void => {
    setProvider(next)
    setBaseUrl(repositoryDefaultBaseUrls[next])
    setError(null)
  }

  const submit = (): void => {
    const result = repositoryConnectionDraft(provider, baseUrl, token)
    if ('error' in result) return setError(result.error)
    setError(null)
    onConnect(result.input)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          onOpenChange(next)
          setError(null)
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>连接仓库账号</DialogTitle>
          <DialogDescription>
            使用具有仓库读取权限的个人访问令牌。支持公共托管与自建实例。
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="repository-provider">服务商</Label>
            <select
              id="repository-provider"
              className={selectClassName}
              value={provider}
              onChange={(event) => changeProvider(event.target.value as RepositoryProvider)}
            >
              {Object.entries(repositoryProviderLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="repository-base-url">实例地址</Label>
            <Input
              id="repository-base-url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder={
                provider === 'gogs' || provider === 'gitea'
                  ? 'https://git.example.com'
                  : 'https://github.com'
              }
              spellCheck={false}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="repository-token">
              <KeyRound className="size-3.5" /> 个人访问令牌（PAT）
            </Label>
            <Input
              id="repository-token"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="粘贴访问令牌"
            />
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
            <Plus data-icon="inline-start" />
            {pending ? '正在连接…' : '连接'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
