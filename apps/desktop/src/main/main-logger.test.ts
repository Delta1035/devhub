import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRotatingFileLogger, installConsoleBridge } from './main-logger'

const dirs: string[] = []
const makeTempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'devhub-logger-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('createRotatingFileLogger', () => {
  it('writes timestamped lines and formats Error stacks', () => {
    const logDir = makeTempDir()
    const logger = createRotatingFileLogger({
      logDir,
      now: () => new Date('2026-12-26T10:00:00.000Z')
    })

    logger.info('started', { pid: 123 })
    logger.error('failed', new Error('kaboom'))

    const content = readFileSync(logger.filePath, 'utf8')
    expect(content).toContain('2026-12-26T10:00:00.000Z [INFO] started { pid: 123 }')
    expect(content).toContain('2026-12-26T10:00:00.000Z [ERROR] failed Error: kaboom')
  })

  it('rotates files once maxBytes is exceeded and keeps at most maxFiles', () => {
    const logDir = makeTempDir()
    const logger = createRotatingFileLogger({
      logDir,
      maxBytes: 80,
      maxFiles: 3,
      now: () => new Date('2026-12-26T10:00:00.000Z')
    })

    for (let i = 1; i <= 6; i++) logger.info(`entry-${i}-${'x'.repeat(20)}`)

    expect(existsSync(join(logDir, 'main.log'))).toBe(true)
    expect(existsSync(join(logDir, 'main.log.1'))).toBe(true)
    expect(existsSync(join(logDir, 'main.log.2'))).toBe(true)
    expect(existsSync(join(logDir, 'main.log.3'))).toBe(false)
    expect(readFileSync(join(logDir, 'main.log'), 'utf8')).toContain('entry-6-')
  })

  it('forwards console calls to the file logger and restores cleanly', () => {
    const logDir = makeTempDir()
    const logger = createRotatingFileLogger({ logDir })
    const origWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const restore = installConsoleBridge(logger)
    console.warn('[updater] stderr detail')
    restore()

    expect(origWarn).toHaveBeenCalledWith('[updater] stderr detail')
    expect(readFileSync(logger.filePath, 'utf8')).toContain('[WARN] [updater] stderr detail')
    origWarn.mockRestore()
  })
})
