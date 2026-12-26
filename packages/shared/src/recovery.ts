import { z } from 'zod'
import { shellIdSchema } from './domain'

/** Why the previous DevHub session ended with active tasks. */
export const sessionRecoveryReasonSchema = z.enum(['update', 'crash', 'restart'])
export type SessionRecoveryReason = z.infer<typeof sessionRecoveryReasonSchema>

export const recoveryGroupItemSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('group'),
  groupId: z.string().min(1),
  name: z.string().min(1)
})
export type RecoveryGroupItem = z.infer<typeof recoveryGroupItemSchema>

export const recoveryScriptItemSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('script'),
  projectId: z.string().min(1),
  projectName: z.string().min(1),
  scriptId: z.string().min(1),
  title: z.string().min(1),
  command: z.string().min(1)
})
export type RecoveryScriptItem = z.infer<typeof recoveryScriptItemSchema>

export const recoveryShellItemSchema = z.object({
  id: z.string().min(1),
  kind: z.literal('shell'),
  projectId: z.string().min(1),
  projectName: z.string().min(1),
  shellId: shellIdSchema,
  title: z.string().min(1),
  cwd: z.string().min(1).optional()
})
export type RecoveryShellItem = z.infer<typeof recoveryShellItemSchema>

export const recoveryItemSchema = z.discriminatedUnion('kind', [
  recoveryGroupItemSchema,
  recoveryScriptItemSchema,
  recoveryShellItemSchema
])
export type RecoveryItem = z.infer<typeof recoveryItemSchema>

export const sessionRecoveryStateSchema = z.object({
  reason: sessionRecoveryReasonSchema,
  previousVersion: z.string().min(1).optional(),
  currentVersion: z.string().min(1).optional(),
  savedAt: z.iso.datetime(),
  orphanCount: z.number().int().min(0),
  items: z.array(recoveryItemSchema).min(1)
})
export type SessionRecoveryState = z.infer<typeof sessionRecoveryStateSchema>

export const sessionRecoverySelectionSchema = z.object({
  itemIds: z.array(z.string().min(1)).max(200)
})
export type SessionRecoverySelection = z.infer<typeof sessionRecoverySelectionSchema>

export const sessionRecoveryFailureSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  message: z.string().min(1)
})
export type SessionRecoveryFailure = z.infer<typeof sessionRecoveryFailureSchema>

export const sessionRecoveryRestoreResultSchema = z.object({
  restoredCount: z.number().int().min(0),
  failed: z.array(sessionRecoveryFailureSchema)
})
export type SessionRecoveryRestoreResult = z.infer<typeof sessionRecoveryRestoreResultSchema>
