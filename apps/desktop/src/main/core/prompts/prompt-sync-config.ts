import { z } from 'zod'

function isSafeRemote(remote: string, auth: 'https' | 'ssh'): boolean {
  const https = /^https:\/\/([A-Za-z0-9.-]+)(?::(\d{1,5}))?\/([A-Za-z0-9._~/-]+)$/.exec(remote)
  const ssh = /^ssh:\/\/git@([A-Za-z0-9.-]+)(?::(\d{1,5}))?\/([A-Za-z0-9._~/-]+)$/.exec(remote)
  const scp = /^git@([A-Za-z0-9.-]+):([A-Za-z0-9._~/-]+)$/.exec(remote)
  const match = auth === 'https' ? https : (ssh ?? scp)
  if (!match) return false
  const path = match[auth === 'ssh' && scp === match ? 2 : 3]!
  const port = scp === match ? undefined : match[2]
  return (
    (!port || (+port >= 1 && +port <= 65535)) &&
    path
      .split('/')
      .every((part) => Boolean(part) && part !== '.' && part !== '..' && !part.startsWith('-'))
  )
}

function isSafeBranch(branch: string): boolean {
  return (
    branch !== '@' &&
    !branch.startsWith('-') &&
    !branch.endsWith('.') &&
    !branch.includes('..') &&
    !branch.includes('@{') &&
    ![...branch].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127) &&
    !/[~^:?*\\]/.test(branch) &&
    !branch.includes('[') &&
    branch
      .split('/')
      .every((part) => Boolean(part) && !part.startsWith('.') && !part.endsWith('.lock'))
  )
}

export const promptSyncConfigSchema = z
  .object({
    remoteUrl: z.string().min(1).max(2048),
    branch: z.string().min(1).max(255).refine(isSafeBranch, 'Invalid branch name'),
    auth: z.enum(['https', 'ssh'])
  })
  .strict()
  .refine((value) => isSafeRemote(value.remoteUrl, value.auth), {
    path: ['remoteUrl'],
    message: 'Invalid or unsafe remote URL'
  })

export type PromptSyncConfig = z.infer<typeof promptSyncConfigSchema>
