import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { settingsApi } from '@/api/settingsApi'
import { useAuthStore } from '@/stores/authStore'
import { useSyncMeter } from '@/composables/useSyncMeter'
import { syncApi } from '@/api/syncApi'
import SettingsView from './SettingsView.vue'

vi.mock('@/api/settingsApi', () => ({ settingsApi: { toggleTaskStatuses: vi.fn() } }))
vi.mock('@/api/syncApi', () => ({ syncApi: { fetchStatus: vi.fn() } }))

const user = {
  uuid: 'first', name: 'Test', email: 'test@example.com', is_admin: false,
  is_super_admin: false, is_active: true, sync_enabled: false, created_at: '', avatar: null,
}
const render = () => mount(SettingsView, { global: { stubs: { RouterLink: true } } })

describe('account task status switch', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useAuthStore().setToken('token')
    useAuthStore().setUser(user)
  })

  it('defaults to visible, saves with sync off, and follows a later change from another device', async () => {
    vi.mocked(settingsApi.toggleTaskStatuses).mockResolvedValue({ ...user, task_statuses_enabled: false })
    const wrapper = render()
    const toggle = wrapper.get<HTMLInputElement>('#task-statuses-toggle')
    expect(toggle.element.checked).toBe(true)
    await toggle.setValue(false)
    await flushPromises()
    expect(settingsApi.toggleTaskStatuses).toHaveBeenCalledWith(false)
    expect(toggle.element.checked).toBe(false)
    vi.mocked(syncApi.fetchStatus).mockResolvedValue({ sync_enabled: false, task_statuses_enabled: true, cursor: null })
    await useSyncMeter().runSync()
    expect(toggle.element.checked).toBe(true)
    expect(useAuthStore().user?.sync_enabled).toBe(false)
    wrapper.unmount()
  })

  it('keeps the previous value on failure and ignores a late response after switching accounts', async () => {
    vi.mocked(settingsApi.toggleTaskStatuses).mockRejectedValueOnce(new Error('offline'))
    const wrapper = render()
    const toggle = wrapper.get<HTMLInputElement>('#task-statuses-toggle')
    await toggle.setValue(false)
    await flushPromises()
    expect(toggle.element.checked).toBe(true)
    expect(wrapper.text()).toContain('Не удалось сохранить')
    vi.mocked(settingsApi.toggleTaskStatuses).mockImplementationOnce(async () => {
      useAuthStore().setToken('second')
      useAuthStore().setUser({ ...user, uuid: 'second' })
      return { ...user, task_statuses_enabled: false }
    })
    await toggle.setValue(false)
    await flushPromises()
    expect(useAuthStore().showTaskStatuses).toBe(true)
    wrapper.unmount()
  })
})
