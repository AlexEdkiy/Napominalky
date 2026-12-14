import { computed, ref } from 'vue'

import { syncApi } from '@/api/syncApi'
import type { SyncStatus, SyncConflict } from '@/types/sync'

/**
 * Инкапсулирует состояние раздела синхронизации в ЛК: список спорных записей
 * (только просмотр — resolve-эндпоинта на бэке нет) и статус аккаунта.
 */
export function useSync() {
  const conflicts = ref<SyncConflict[]>([])
  const status = ref<SyncStatus | null>(null)
  const isLoading = ref(false)
  const error = ref<string | null>(null)

  const unresolvedCount = computed(
    () => conflicts.value.filter((conflict) => conflict.resolved_at === null).length,
  )

  function resolveError(e: unknown): void {
    error.value = e instanceof Error ? e.message : 'Не удалось выполнить операцию'
  }

  async function load(page?: number): Promise<void> {
    isLoading.value = true
    error.value = null
    try {
      const response = await syncApi.fetchConflicts(page)
      conflicts.value = response.data
    } catch (e) {
      resolveError(e)
    } finally {
      isLoading.value = false
    }
  }

  async function loadStatus(): Promise<void> {
    try {
      status.value = await syncApi.fetchStatus()
    } catch (e) {
      resolveError(e)
    }
  }

  return { conflicts, status, isLoading, error, unresolvedCount, load, loadStatus }
}
