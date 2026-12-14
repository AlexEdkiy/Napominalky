import { t } from '@/i18n'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { settingsApi } from '@/api/settingsApi'
import { useAuthStore } from '@/stores/authStore'
import { useSettingsStore } from '@/stores/settingsStore'

export function useSettings() {
  const settings = useSettingsStore()
  const token = useAuthStore((s) => s.token)
  const serverEnabled = useAuthStore((s) => s.syncEnabled)
  const user = useAuthStore((s) => s.user)
  const taskStatusesEnabled = user?.task_statuses_enabled !== false
  const canEditStatuses = Boolean(token && user)
  const statusesMutation = useMutation({
    mutationFn: async ({ enabled, token }: { enabled: boolean; token: string }) => {
      const updated = await settingsApi.updateTaskStatuses(enabled, token)
      if (updated.task_statuses_enabled !== enabled) throw new Error('task_statuses_not_saved')
      return updated
    },
    onSuccess: (updated, request) => {
      const current = useAuthStore.getState()
      if (current.token !== request.token || current.user?.uuid !== updated.uuid) return
      current.setUser({ ...current.user, task_statuses_enabled: request.enabled })
    },
  })
  const toggleTaskStatuses = (enabled: boolean): void => {
    if (!token || !canEditStatuses || statusesMutation.isPending) return
    statusesMutation.mutate({ enabled, token })
  }
  const [syncError, setSyncError] = useState<string | null>(null)
  const syncEnabled = token !== null && serverEnabled && settings.isHydrated && settings.syncEnabled
  const syncMutation = useMutation({
    mutationFn: ({ enabled, token }: { enabled: boolean; token: string }) => settingsApi.updateSyncEnabled(enabled, token),
    onSuccess: (user, request) => {
      if (useAuthStore.getState().token !== request.token) return
      const current = useAuthStore.getState()
      current.setUser(current.user ? { ...current.user, sync_enabled: user.sync_enabled } : user)
      if (request.enabled && user.sync_enabled) {
        void settings.setSyncEnabled(true).catch(() => setSyncError(t("Не удалось сохранить настройку на устройстве.")))
      }
    },
    onError: (_error, request) => {
      if (useAuthStore.getState().token !== request.token) return
      // Failure must never undo the user's decision to stop data transfer.
      void settings.setSyncEnabled(false).catch(() => {})
      setSyncError(request.enabled
        ? t("Не удалось включить синхронизацию. Проверьте подключение и повторите.")
        : t("На устройстве синхронизация выключена. Настройку аккаунта на сервере обновить не удалось."))
    },
  })

  const toggleSync = (): void => {
    if (!token || !settings.isHydrated || syncMutation.isPending) return
    setSyncError(null)
    const next = !syncEnabled
    if (!next) {
      void settings.setSyncEnabled(false).catch(() => setSyncError(t("Не удалось сохранить настройку на устройстве.")))
    }
    syncMutation.mutate({ enabled: next, token })
  }

  const toggleNotifications = async (): Promise<void> => {
    useSettingsStore.setState({ notificationsError: null })
    try { await settings.setNotificationsEnabled(!settings.notificationsEnabled) }
    catch { useSettingsStore.setState({ notificationsError: t("Не удалось сохранить настройку уведомлений.") }) }
  }

  return {
    taskStatusesEnabled, toggleTaskStatuses, canEditStatuses,
    isSavingStatuses: statusesMutation.isPending,
    statusesError: statusesMutation.isError && statusesMutation.variables?.token === token
      ? t("Не удалось сохранить настройку. Попробуйте ещё раз.") : null,
    ...settings, syncEnabled, toggleNotifications, toggleSync, syncError,
    canSync: token !== null && settings.isHydrated,
    isSyncUpdating: syncMutation.isPending,
  }
}
