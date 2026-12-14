jest.mock('@/api/settingsApi', () => ({ settingsApi: { updateSyncEnabled: jest.fn(), updateTaskStatuses: jest.fn() } }))
import React from 'react'
import { act, renderHook, cleanup, waitFor } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useSettings } from '../useSettings'
import { useAuthStore } from '@/stores/authStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { settingsApi } from '@/api/settingsApi'
import type { User } from '@/types/auth'

const user: User = { uuid: 'a', name: 'Alice', email: 'a@example.com', is_admin: false, sync_enabled: true, created_at: '2026-01-01' }
const update = settingsApi.updateSyncEnabled as jest.MockedFunction<typeof settingsApi.updateSyncEnabled>
let client: QueryClient
const mount = () => renderHook(() => useSettings(), { wrapper: ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children) })
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity } } })
  useAuthStore.setState({ token: 'fixture-token', user, syncEnabled: true })
  useSettingsStore.setState({ syncEnabled: true, isHydrated: true })
  update.mockReset().mockImplementation(async (enabled) => ({ ...user, sync_enabled: enabled }))
})
afterEach(async () => { await cleanup(); client.clear() })

it('shows the effective state when server and local settings disagree', async () => {
  useSettingsStore.setState({ syncEnabled: false })
  const { result } = await mount()
  expect(result.current.syncEnabled).toBe(false)
  await act(async () => { result.current.toggleSync() })
  await waitFor(() => expect(update).toHaveBeenCalledWith(true, 'fixture-token'))
  await waitFor(() => expect(result.current.syncEnabled).toBe(true))
})
it('OFF immediately pauses locally and a network failure cannot enable it again', async () => {
  update.mockRejectedValue(new Error('offline'))
  const { result } = await mount()
  await act(async () => { result.current.toggleSync() })
  expect(result.current.syncEnabled).toBe(false)
  expect(useSettingsStore.getState().syncEnabled).toBe(false)
  await waitFor(() => expect(result.current.syncError).toContain('выключена'))
  await act(async () => { useAuthStore.getState().setUser(user) })
  expect(useSettingsStore.getState().syncEnabled).toBe(false)
})
it('failed ON stays off and can be retried', async () => {
  useSettingsStore.setState({ syncEnabled: false })
  update.mockRejectedValueOnce(new Error('offline'))
  const { result } = await mount()
  await act(async () => { result.current.toggleSync() })
  await waitFor(() => expect(result.current.syncError).toContain('Не удалось включить'))
  expect(result.current.syncEnabled).toBe(false)
  await waitFor(() => expect(result.current.isSyncUpdating).toBe(false))
  await act(async () => { result.current.toggleSync() })
  await waitFor(() => expect(result.current.syncEnabled).toBe(true))
})
it('does not apply a settings response to another account', async () => {
  let resolve!: (value: User) => void
  update.mockImplementation(() => new Promise((done) => { resolve = done }))
  const { result } = await mount()
  await act(async () => { result.current.toggleSync() })
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  await act(async () => {
    useAuthStore.setState({ token: 'other-token', user: null, syncEnabled: false })
    resolve(user)
  })
  await waitFor(() => expect(result.current.isSyncUpdating).toBe(false))
  expect(useAuthStore.getState().user).toBeNull()
  expect(useAuthStore.getState().syncEnabled).toBe(false)
})

it('waits for the account before enabling local transfer even if the cached profile says ON', async () => {
  useSettingsStore.setState({ syncEnabled: false })
  let resolve!: (value: User) => void
  update.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
  const { result } = await mount()
  await act(async () => { result.current.toggleSync() })
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(useSettingsStore.getState().syncEnabled).toBe(false)
  expect(result.current.syncEnabled).toBe(false)
  await act(async () => { resolve(user) })
  await waitFor(() => expect(result.current.syncEnabled).toBe(true))
})

it('saves task visibility independently of sync and retains the last confirmed choice on failure', async () => {
  const save = jest.mocked(settingsApi.updateTaskStatuses)
  save.mockResolvedValueOnce({ ...user, task_statuses_enabled: false })
  useSettingsStore.setState({ syncEnabled: false })
  const { result } = await mount()
  expect(result.current.taskStatusesEnabled).toBe(true)
  await act(async () => { result.current.toggleTaskStatuses(false) })
  await waitFor(() => expect(result.current.taskStatusesEnabled).toBe(false))
  expect(save).toHaveBeenCalledWith(false, 'fixture-token')
  expect(result.current.syncEnabled).toBe(false)
  expect(update).not.toHaveBeenCalled()
  save.mockRejectedValueOnce(new Error('offline'))
  await act(async () => { result.current.toggleTaskStatuses(true) })
  await waitFor(() => expect(result.current.statusesError).toBeTruthy())
  expect(result.current.taskStatusesEnabled).toBe(false)
  save.mockResolvedValueOnce({ ...user, task_statuses_enabled: true })
  await act(async () => { result.current.toggleTaskStatuses(true) })
  await waitFor(() => expect(result.current.taskStatusesEnabled).toBe(true))
  expect(result.current.statusesError).toBeNull()
})

it('does not apply the previous account preference to a new session', async () => {
  const { result } = await mount()
  jest.mocked(settingsApi.updateTaskStatuses).mockImplementationOnce(async () => {
    useAuthStore.setState({ token: 'new-token', user: { ...user, uuid: 'b' } })
    return { ...user, task_statuses_enabled: false }
  })
  await act(async () => { result.current.toggleTaskStatuses(false) })
  await waitFor(() => expect(useAuthStore.getState().token).toBe('new-token'))
  await waitFor(() => expect(result.current.isSavingStatuses).toBe(false))
  expect(useAuthStore.getState().user?.uuid).toBe('b')
  expect(result.current.taskStatusesEnabled).toBe(true)
})
