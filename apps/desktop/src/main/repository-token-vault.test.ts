import { mkdtemp, readFile, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  dir: '',
  available: true,
  backend: 'gnome_libsecret'
}))

vi.mock('electron', () => ({
  app: { getPath: () => electron.dir },
  safeStorage: {
    isEncryptionAvailable: () => electron.available,
    getSelectedStorageBackend: () => electron.backend,
    encryptString: (value: string) => Buffer.from(`encrypted:${value}`),
    decryptString: (value: Buffer) => value.toString().replace(/^encrypted:/, '')
  }
}))

import { createElectronCredentialVault } from './repository-token-vault'

const tempDirs: string[] = []
beforeEach(async () => {
  electron.dir = await mkdtemp(join(tmpdir(), 'devhub-vault-'))
  tempDirs.push(electron.dir)
  electron.available = true
  electron.backend = 'gnome_libsecret'
})
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('Electron credential vault', () => {
  it('stores encrypted values and never writes the token as plaintext', async () => {
    const vault = createElectronCredentialVault()
    await vault.set('repository:one', 'secret-token')
    await expect(vault.get('repository:one')).resolves.toBe('secret-token')

    const raw = await readFile(join(electron.dir, 'repository-credentials.json'), 'utf8')
    expect(raw).not.toContain('secret-token')
    expect(raw).toContain(Buffer.from('encrypted:secret-token').toString('base64'))
  })

  it.runIf(process.platform === 'linux')('rejects Linux basic_text storage', async () => {
    electron.backend = 'basic_text'
    const vault = createElectronCredentialVault()
    await expect(vault.set('repository:one', 'secret-token')).rejects.toThrow('不会以明文保存')
  })

  it('rejects systems without secure storage', async () => {
    electron.available = false
    const vault = createElectronCredentialVault()
    await expect(vault.set('repository:one', 'secret-token')).rejects.toThrow('安全凭据存储不可用')
  })
})
