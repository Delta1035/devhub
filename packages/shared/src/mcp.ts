import { z } from 'zod'

export const mcpClientSchema = z.enum(['claude', 'codex'])
export type McpClient = z.infer<typeof mcpClientSchema>

const stringMap = z.record(z.string().min(1).max(200), z.string().max(10000))
const nameSchema = z
  .string()
  .regex(/^[A-Za-z0-9_][A-Za-z0-9_-]{0,99}$/)
  .refine((name) => !['__proto__', 'constructor', 'prototype'].includes(name))
export const mcpServerSchema = z.discriminatedUnion('transport', [
  z
    .object({
      name: nameSchema,
      transport: z.literal('stdio'),
      command: z.string().trim().min(1).max(2000),
      args: z.array(z.string().max(10000)).max(100),
      env: stringMap
    })
    .strict(),
  z
    .object({
      name: nameSchema,
      transport: z.enum(['http', 'sse']),
      url: z
        .url()
        .max(4000)
        .refine((value) => /^https?:\/\/[^/@\s]+(?:[/?#]|$)/i.test(value)),
      headers: stringMap
    })
    .strict()
])
export type McpServer = z.infer<typeof mcpServerSchema>
export interface McpServerView {
  server: McpServer
  enabled: Record<McpClient, boolean>
  attention: McpClient | null
}
export interface McpImportResult {
  imported: number
  skipped: number
}
