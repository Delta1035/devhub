import { chmod, mkdir, readFile, rename, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import { app, safeStorage } from 'electron'
import { DevhubError } from '@devhub/shared'
import type { CredentialVault } from './core/repositories/types'

interface VaultFile {
  version: 1
  entries: Record<string, string>
}

export function createElectronCredentialVault(): CredentialVault {
  const filePath = join(app.getPath('userData'), 'repository-credentials.json')
  let queue: Promise<unknown> = Promise.resolve()

  const assertAvailable = (): void => {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new DevhubError(
        'REPOSITORY_CREDENTIAL_UNAVAILABLE',
        '系统安全凭据存储不可用，请先配置系统钥匙串或密钥环'
      )
    }
    if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
      throw new DevhubError(
        'REPOSITORY_CREDENTIAL_UNAVAILABLE',
        '当前 Linux 会话没有可用密钥环，DevHub 不会以明文保存仓库令牌'
      )
    }
  }

  const read = async (): Promise<VaultFile> => {
    try {
      const parsed = JSON.parse(await readFile(filePath, 'utf8')) as VaultFile
      if (parsed.version === 1 && parsed.entries) return parsed
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw new DevhubError('REPOSITORY_CREDENTIAL_UNAVAILABLE', '无法读取系统凭据存储')
      }
    }
    return { version: 1, entries: {} }
  }

  const serial = <T>(step: () => Promise<T>): Promise<T> => {
    const next = queue.then(step)
    queue = next.catch(() => undefined)
    return next
  }

  const write = async (value: VaultFile): Promise<void> => {
    await mkdir(dirname(filePath), { recursive: true })
    const tempPath = `${filePath}.tmp`
    await writeFile(tempPath, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 })
    await chmod(tempPath, 0o600)
    await rename(tempPath, filePath)
  }

  return {
    set: (key, value) =>
      serial(async () => {
        assertAvailable()
        const file = await read()
        file.entries[key] = safeStorage.encryptString(value).toString('base64')
        await write(file)
      }),
    get: (key) =>
      serial(async () => {
        assertAvailable()
        const file = await read()
        const encrypted = file.entries[key]
        return encrypted ? safeStorage.decryptString(Buffer.from(encrypted, 'base64')) : null
      }),
    delete: (key) =>
      serial(async () => {
        const file = await read()
        if (!file.entries[key]) return
        delete file.entries[key]
        await write(file)
      })
  }
}
