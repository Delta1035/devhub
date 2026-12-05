import { describe, expect, it, vi } from 'vitest'
import { createProviderHttpClient } from './http-client'

const clientWith = (fetchFn: typeof fetch) =>
  createProviderHttpClient({ apiUrl: 'https://api.example.com', fetchFn })

describe('provider HTTP client', () => {
  it('sends bearer auth without including the token in errors', async () => {
    const fetchFn = vi.fn(async () => new Response('unauthorized', { status: 401 })) as typeof fetch
    await expect(clientWith(fetchFn).get('/user', 'secret-token')).rejects.toMatchObject({
      code: 'REPOSITORY_AUTH_FAILED'
    })
    expect(fetchFn).toHaveBeenCalledWith(
      new URL('https://api.example.com/user'),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer secret-token' })
      })
    )
  })

  it('maps rate limits and forbidden responses to stable errors', async () => {
    const limited = vi.fn(
      async () =>
        new Response('limited', {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0' }
        })
    ) as typeof fetch
    await expect(clientWith(limited).get('/user', 'token')).rejects.toMatchObject({
      code: 'REPOSITORY_RATE_LIMITED'
    })

    const forbidden = vi.fn(async () => new Response('forbidden', { status: 403 })) as typeof fetch
    await expect(clientWith(forbidden).get('/user', 'token')).rejects.toMatchObject({
      code: 'REPOSITORY_FORBIDDEN'
    })

    const throttled = vi.fn(async () => new Response('throttled', { status: 429 })) as typeof fetch
    await expect(clientWith(throttled).get('/user', 'token')).rejects.toMatchObject({
      code: 'REPOSITORY_RATE_LIMITED'
    })
  })

  it('rejects malformed provider responses', async () => {
    const fetchFn = vi.fn(async () => new Response('not-json', { status: 200 })) as typeof fetch
    await expect(clientWith(fetchFn).get('/user', 'token')).rejects.toMatchObject({
      code: 'REPOSITORY_PROVIDER_ERROR'
    })
  })

  it('does not expose network details or credentials', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('socket secret-token failed')
    }) as typeof fetch
    await expect(clientWith(fetchFn).get('/user', 'secret-token')).rejects.toMatchObject({
      code: 'REPOSITORY_PROVIDER_ERROR',
      message: '无法连接仓库服务，请检查网络和地址'
    })
  })
})
