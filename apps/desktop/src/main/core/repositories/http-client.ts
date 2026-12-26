import { DevhubError } from '@devhub/shared'

export interface ProviderHttpResponse<T> {
  data: T
  headers: Headers
}

export interface ProviderHttpClient {
  get<T>(path: string, token: string): Promise<ProviderHttpResponse<T>>
}

interface ProviderHttpClientOptions {
  apiUrl: string
  fetchFn?: typeof fetch
  timeoutMs?: number
}

export function createProviderHttpClient({
  apiUrl,
  fetchFn = fetch,
  timeoutMs = 15_000
}: ProviderHttpClientOptions): ProviderHttpClient {
  const get = async <T>(path: string, token: string): Promise<ProviderHttpResponse<T>> => {
    const url = new URL(path.replace(/^\//, ''), `${apiUrl.replace(/\/$/, '')}/`)
    let response: Response
    try {
      response = await fetchFn(url, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'DevHub-Repository-Manager'
        },
        signal: AbortSignal.timeout(timeoutMs)
      })
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new DevhubError('REPOSITORY_PROVIDER_ERROR', '仓库服务请求超时，请稍后重试')
      }
      throw new DevhubError('REPOSITORY_PROVIDER_ERROR', '无法连接仓库服务，请检查网络和地址')
    }

    if (!response.ok) throwProviderError(response)
    if (response.status === 204) return { data: undefined as T, headers: response.headers }
    try {
      return { data: (await response.json()) as T, headers: response.headers }
    } catch {
      throw new DevhubError('REPOSITORY_PROVIDER_ERROR', '仓库服务返回了无法解析的数据')
    }
  }

  return { get }
}

function throwProviderError(response: Response): never {
  if (response.status === 401) {
    throw new DevhubError('REPOSITORY_AUTH_FAILED', '访问令牌无效或已过期')
  }
  if (response.status === 403) {
    const limited = response.headers.get('x-ratelimit-remaining') === '0'
    throw new DevhubError(
      limited ? 'REPOSITORY_RATE_LIMITED' : 'REPOSITORY_FORBIDDEN',
      limited ? '仓库服务 API 请求次数已用尽，请稍后重试' : '访问令牌没有执行此操作的权限'
    )
  }
  if (response.status === 429) {
    throw new DevhubError('REPOSITORY_RATE_LIMITED', '仓库服务请求过于频繁，请稍后重试')
  }
  if (response.status === 404) {
    throw new DevhubError('REPOSITORY_NOT_FOUND', '仓库服务地址或资源不存在')
  }
  throw new DevhubError('REPOSITORY_PROVIDER_ERROR', `仓库服务请求失败（HTTP ${response.status}）`)
}

export function nextLink(headers: Headers): string | null {
  const link = headers.get('link')
  if (!link) return null
  for (const part of link.split(',')) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/)
    if (match?.[1]) return match[1]
  }
  return null
}
