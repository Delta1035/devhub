import { z } from 'zod'

export const skillClientSchema = z.enum(['claude', 'codex'])
export type SkillClient = z.infer<typeof skillClientSchema>
export const skillNameSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/)
  .refine((name) => !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name))
export const skillRepositorySchema = z
  .object({
    url: z
      .string()
      .max(2048)
      .regex(
        /^(?:https:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?|http:\/\/127\.0\.0\.1(?::[0-9]{1,5})?)\/[A-Za-z0-9._~/-]+$/
      )
      .refine((url) => {
        const authority = url.split('/')[2] ?? ''
        const [host = '', port] = authority.split(':')
        if (port && (Number(port) < 1 || Number(port) > 65535)) return false
        if (
          !host.split('.').every((part) => /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(part))
        )
          return false
        return url
          .split('/')
          .slice(3)
          .every((part) => part && part !== '.' && part !== '..' && !part.startsWith('-'))
      }),
    branch: z
      .string()
      .min(1)
      .max(255)
      .regex(/^[A-Za-z0-9._/-]+$/)
      .refine(
        (value) =>
          !value.startsWith('-') &&
          !value.endsWith('.') &&
          !value.includes('..') &&
          value.split('/').every((part) => part && !part.startsWith('.') && !part.endsWith('.lock'))
      ),
    path: z
      .string()
      .max(500)
      .refine(
        (value) =>
          value === '' ||
          value
            .split('/')
            .every(
              (part) =>
                /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(part) &&
                part !== '.' &&
                part !== '..' &&
                part !== '.git'
            )
      )
  })
  .strict()
export type SkillRepository = z.infer<typeof skillRepositorySchema>
export interface SkillView {
  name: string
  source: SkillRepository | null
  enabled: Record<SkillClient, boolean>
  attention: SkillClient | null
}
export interface SkillImportResult {
  imported: number
  skipped: number
}
export interface SkillBackup {
  id: string
  name: string
  createdAt: string
  reason: 'update' | 'uninstall'
}
