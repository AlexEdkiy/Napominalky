import { apiClient } from '@/api/client'
import type { ApiResponse } from '@/types/api'
import type { User } from '@/types/auth'

export const settingsApi = {
  updateTaskStatuses: async (enabled: boolean, token: string): Promise<User> => {
    const { data } = await apiClient.patch<ApiResponse<User>>(
      'settings/task-statuses',
      { task_statuses_enabled: enabled },
      { headers: { Authorization: `Bearer ${token}` } },
    )
    return data.data
  },
  updateSyncEnabled: async (enabled: boolean, token: string): Promise<User> => {
    const { data } = await apiClient.patch<ApiResponse<User>>(
      'settings/sync',
      { sync_enabled: enabled },
      { headers: { Authorization: `Bearer ${token}` } },
    )
    return data.data
  },
}
