import { isIP } from 'net'
import { DevhubError } from '@devhub/shared'
import type { RepositoryProvider } from '@devhub/shared'
import { repositoryDefaultBaseUrls } from '@devhub/shared'

export function normalizeRepositoryBaseUrl(provider: RepositoryProvider, rawUrl?: string): string {
  const value = (rawUrl?.trim() || repositoryDefaultBaseUrls[provider]).replace(/\/+$/, '')
  if (!value) {
    throw new DevhubError('INVALID_INPUT', '请填写自建仓库服务的地址')
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new DevhubError('INVALID_INPUT', '仓库服务地址格式无效')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new DevhubError('REPOSITORY_INSECURE_URL', '仓库服务地址只支持 HTTP 或 HTTPS')
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new DevhubError('INVALID_INPUT', '仓库服务地址不能包含凭据、查询参数或片段')
  }
  const loopback =
    url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
  if (url.protocol === 'http:' && !loopback) {
    throw new DevhubError(
      'REPOSITORY_INSECURE_URL',
      '非本机仓库服务必须使用 HTTPS，以避免访问令牌明文传输'
    )
  }
  if (url.hostname !== 'localhost' && isIP(url.hostname.replace(/^\[|\]$/g, '')) === 0) {
    if (!url.hostname.includes('.')) {
      throw new DevhubError('INVALID_INPUT', '请填写完整的仓库服务域名或 IP 地址')
    }
  }
  return url.toString().replace(/\/$/, '')
}

export function repositoryCredentialKey(connectionId: string): string {
  return `repository:${connectionId}`
}

export function dateValue(value: unknown, fallback?: string): string {
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date.toISOString()
  }
  if (fallback) return fallback
  return new Date(0).toISOString()
}
