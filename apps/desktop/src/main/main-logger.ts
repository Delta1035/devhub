import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { inspect } from 'node:util'

export type LogLevel = 'INFO' | 'WARN' | 'ERROR'

export interface FileLoggerOptions {
  logDir: string
  fileName?: string
  maxBytes?: number
  /** Total number of files to retain, including the active log file. */
  maxFiles?: number
  now?: () => Date
}

export interface FileLogger {
  readonly filePath: string
  write(level: LogLevel, args: unknown[]): void
  info(...args: unknown[]): void
  warn(...args: unknown[]): void
  error(...args: unknown[]): void
}

const defaultMaxBytes = 5 * 1024 * 1024
const defaultMaxFiles = 5

function formatArg(arg: unknown): string {
  if (arg instanceof Error) return arg.stack ?? `${arg.name}: ${arg.message}`
  if (typeof arg === 'string') return arg
  return inspect(arg, { depth: 4, breakLength: Infinity, compact: true })
}

/**
 * Zero-dependency rotating file logger for the main process (`userData/logs/main.log`).
 * Never throws on disk errors so logging failures cannot crash DevHub or recurse.
 */
export function createRotatingFileLogger({
  logDir,
  fileName = 'main.log',
  maxBytes = defaultMaxBytes,
  maxFiles = defaultMaxFiles,
  now = () => new Date()
}: FileLoggerOptions): FileLogger {
  const filePath = join(logDir, fileName)
  const keepFiles = Math.max(1, maxFiles)

  const rotateIfNeeded = (incomingBytes: number): void => {
    if (!existsSync(filePath)) return
    const currentSize = statSync(filePath).size
    if (currentSize + incomingBytes <= maxBytes) return

    if (keepFiles === 1) {
      unlinkSync(filePath)
      return
    }
    const oldest = `${filePath}.${keepFiles - 1}`
    if (existsSync(oldest)) unlinkSync(oldest)
    for (let index = keepFiles - 2; index >= 1; index--) {
      const from = `${filePath}.${index}`
      const to = `${filePath}.${index + 1}`
      if (existsSync(from)) renameSync(from, to)
    }
    renameSync(filePath, `${filePath}.1`)
  }

  const write = (level: LogLevel, args: unknown[]): void => {
    const body = args.map(formatArg).join(' ')
    const line = `${now().toISOString()} [${level}] ${body}\n`
    try {
      mkdirSync(logDir, { recursive: true })
      rotateIfNeeded(Buffer.byteLength(line, 'utf8'))
      appendFileSync(filePath, line, 'utf8')
    } catch {
      // Disk full / permission error must never crash or recurse into console.error.
    }
  }

  return {
    filePath,
    write,
    info: (...args) => write('INFO', args),
    warn: (...args) => write('WARN', args),
    error: (...args) => write('ERROR', args)
  }
}

/**
 * Redirects `console.log/info/warn/error` to both the original console and the file logger.
 * Uses a re-entrancy guard so nothing inside the bridge can loop back into itself.
 */
export function installConsoleBridge(logger: FileLogger): () => void {
  const original = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console)
  }
  let writing = false

  const wrap =
    (level: LogLevel, fn: (...args: unknown[]) => void) =>
    (...args: unknown[]): void => {
      fn(...args)
      if (writing) return
      writing = true
      try {
        logger.write(level, args)
      } finally {
        writing = false
      }
    }

  console.log = wrap('INFO', original.log)
  console.info = wrap('INFO', original.info)
  console.warn = wrap('WARN', original.warn)
  console.error = wrap('ERROR', original.error)

  return () => {
    console.log = original.log
    console.info = original.info
    console.warn = original.warn
    console.error = original.error
  }
}
