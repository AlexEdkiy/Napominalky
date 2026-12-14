import { ref } from 'vue'

import { settingsApi } from '@/api/settingsApi'
import { useAuthStore } from '@/stores/authStore'
import { useSettingsStore } from '@/stores/settingsStore'
import type { Theme } from '@/stores/settingsStore'

/**
 * Инкапсулирует действия раздела «Настройки» ЛК:
 * - toggleSync: PATCH /settings/sync + обновление authStore.user
 * - setTheme: сохраняет тему в settingsStore (localStorage)
 * - toggleNotifications: сохраняет флаг уведомлений локально
 */
export function useSettings() {
  const auth = useAuthStore()
  const settings = useSettingsStore()

  const isSavingStatuses = ref(false)
  const statusesError = ref<string | null>(null)

  async function toggleTaskStatuses(enabled: boolean): Promise<void> {
    const { token, user } = auth
    if (!token || !user || isSavingStatuses.value) return
    isSavingStatuses.value = true
    statusesError.value = null
    try {
      const updated = await settingsApi.toggleTaskStatuses(enabled)
      if (auth.token !== token || auth.user?.uuid !== user.uuid) return
      if (updated.task_statuses_enabled !== enabled) throw new Error()
      auth.setUser({ ...auth.user, task_statuses_enabled: enabled })
    } catch {
      if (auth.token === token) statusesError.value = 'Не удалось сохранить настройку. Попробуйте ещё раз.'
    } finally {
      isSavingStatuses.value = false
    }
  }

  function handleTaskStatuses(event: Event): void {
    const input = event.target as HTMLInputElement
    const enabled = input.checked
    input.checked = auth.showTaskStatuses
    void toggleTaskStatuses(enabled)
  }

  const isSyncLoading = ref(false)
  const syncError = ref<string | null>(null)

  async function toggleSync(enabled: boolean): Promise<void> {
    isSyncLoading.value = true
    syncError.value = null
    try {
      const token = auth.token
      const updatedUser = await settingsApi.toggleSync(enabled)
      if (auth.token === token && auth.user) auth.setUser({ ...auth.user, sync_enabled: updatedUser.sync_enabled })
    } catch (e) {
      syncError.value = e instanceof Error ? e.message : 'Не удалось изменить настройку синхронизации'
    } finally {
      isSyncLoading.value = false
    }
  }

  function setTheme(theme: Theme): void {
    settings.setTheme(theme)
  }

  function toggleNotifications(enabled: boolean): void {
    settings.setNotificationsEnabled(enabled)
  }

  return {
    isSavingStatuses, statusesError, handleTaskStatuses,
    isSyncLoading,
    syncError,
    toggleSync,
    setTheme,
    toggleNotifications,
  }
}
