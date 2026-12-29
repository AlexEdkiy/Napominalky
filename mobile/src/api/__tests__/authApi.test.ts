import { AxiosError, AxiosHeaders } from 'axios'
import { apiClient } from '../client'
import { authApi } from '../authApi'
import { useAuthStore } from '@/stores/authStore'

describe('authApi.deleteAccount', () => {
  const originalAdapter = apiClient.defaults.adapter

  afterEach(() => {
    if (originalAdapter !== undefined) apiClient.defaults.adapter = originalAdapter
    else delete apiClient.defaults.adapter
    useAuthStore.setState({ token: null })
  })

  it('sends DELETE /api/v1/account with the current Bearer token and resolves on 204', async () => {
    useAuthStore.setState({ token: 'active-token' })
    const adapter = jest.fn(async (config) => ({
      data: '',
      status: 204,
      statusText: 'No Content',
      headers: new AxiosHeaders(),
      config,
    }))
    apiClient.defaults.adapter = adapter

    await expect(authApi.deleteAccount()).resolves.toBeUndefined()

    expect(adapter).toHaveBeenCalledTimes(1)
    const requestConfig = adapter.mock.calls[0]?.[0]
    expect(requestConfig?.method).toBe('delete')
    expect(requestConfig?.baseURL).toMatch(/\/api\/v1$/)
    expect(requestConfig?.url).toBe('account')
    expect(requestConfig?.headers?.Authorization).toBe('Bearer active-token')
  })

  it('propagates server errors without swallowing them', async () => {
    useAuthStore.setState({ token: 'active-token' })
    apiClient.defaults.adapter = async (config) => {
      throw new AxiosError(
        'Server Error',
        'ERR_BAD_RESPONSE',
        config,
        {},
        {
          status: 500,
          data: { message: 'Internal Server Error' },
          statusText: 'Internal Server Error',
          headers: new AxiosHeaders(),
          config,
        },
      )
    }

    await expect(authApi.deleteAccount()).rejects.toThrow('Server Error')
  })
})
