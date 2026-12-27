import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promptDocumentSchema, type PromptDocument } from '@devhub/shared'
import { parse } from 'yaml'
import { z } from 'zod'
import {
  decodePrompt,
  decodePromptUtf8,
  encodePrompt,
  PromptDocumentError,
  type DecodedPrompt
} from './prompt-codec'

interface StoredPrompt extends DecodedPrompt {
  path: string
}

export interface PromptStore {
  list(): Promise<PromptDocument[]>
  save(input: PromptDocument): Promise<void>
  delete(id: string): Promise<void>
}

export function createPromptStore(root: string, replace: typeof rename = rename): PromptStore {
  const directory = join(root, 'prompts')
  const manifest = join(root, 'devhub-prompts.yaml')
  let pending: Promise<unknown> = Promise.resolve()

  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation, operation)
    pending = result.catch(() => undefined)
    return result
  }

  async function scan(): Promise<Map<string, StoredPrompt>> {
    const found = new Map<string, StoredPrompt>()
    try {
      const info = await lstat(manifest)
      if (!info.isFile() || info.isSymbolicLink()) throw new Error(`${manifest}: invalid file`)
      z.object({ schemaVersion: z.literal(1) }).parse(
        parse(decodePromptUtf8(await readFile(manifest), manifest))
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    async function visit(dir: string): Promise<void> {
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
        throw error
      }
      for (const entry of entries) {
        const path = join(dir, entry.name)
        if (entry.isSymbolicLink()) throw new Error(`${path}: symbolic links are not supported`)
        if (entry.isDirectory()) {
          await visit(path)
        } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
          const decoded = decodePrompt(decodePromptUtf8(await readFile(path), path), path)
          const previous = found.get(decoded.prompt.id)
          if (previous)
            throw new PromptDocumentError(
              `Duplicate prompt ID ${decoded.prompt.id}: ${previous.path}, ${path}`
            )
          found.set(decoded.prompt.id, { ...decoded, path })
        }
      }
    }
    try {
      const info = await lstat(directory)
      if (!info.isDirectory() || info.isSymbolicLink())
        throw new Error(`${directory}: invalid directory`)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    await visit(directory)
    return found
  }

  return {
    list: () => serial(async () => [...(await scan()).values()].map(({ prompt }) => prompt)),
    save: (input: PromptDocument) =>
      serial(async () => {
        const prompt = promptDocumentSchema.parse(input)
        const current = (await scan()).get(prompt.id)
        await mkdir(directory, { recursive: true })
        const manifestTemp = join(root, `.devhub-manifest-${randomUUID()}.tmp`)
        try {
          await writeFile(manifestTemp, 'schemaVersion: 1\n', { encoding: 'utf8', flag: 'wx' })
          try {
            await link(manifestTemp, manifest)
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
          }
        } finally {
          await unlink(manifestTemp).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error
          })
        }
        const path = current?.path ?? join(directory, `${prompt.id}.md`)
        if (!current) {
          try {
            await lstat(path)
            throw new Error(`${path}: target already exists`)
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          }
        }
        const temporary = join(directory, `.devhub-${randomUUID()}.tmp`)
        try {
          await writeFile(temporary, encodePrompt(prompt, current?.metadata), {
            encoding: 'utf8',
            flag: 'wx'
          })
          await replace(temporary, path)
        } finally {
          await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error
          })
        }
      }),
    delete: (id: string) =>
      serial(async () => {
        const current = (await scan()).get(id)
        if (current) await unlink(current.path)
      })
  }
}
