import { apiClient } from '@/api/client'
import type { PaginatedResponse } from '@/types/api'
import type { SyncConflict, SyncStatus } from '@/types/sync'

export const syncApi = {
  /**
   * Пагинированный список спорных записей (GET /sync/conflicts).
   * Эндпоинта разрешения конфликтов на бэке нет — конфликты только для просмотра.
   */
  fetchConflicts: async (page?: number): Promise<PaginatedResponse<SyncConflict>> => {
    const { data } = await apiClient.get<PaginatedResponse<SyncConflict>>('/sync/conflicts', {
      params: page !== undefined ? { page } : undefined,
    })
    return data
  },

  fetchStatus: async (): Promise<SyncStatus> => {
    const { data } = await apiClient.get<{ data: SyncStatus }>('/sync/status')
    return data.data
  },
}
