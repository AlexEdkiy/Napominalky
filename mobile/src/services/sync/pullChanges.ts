import { db as defaultDb, type Database } from '@/db/client'
import type { SyncSession } from './syncSession'
import { syncApi } from '@/api/syncApi'
import { applyChanges } from './applyChanges'
import { withBackoff } from './backoff'
import { getLastPulledRevision } from './syncMeta'

/**
 * Тянет изменения с сервера страницами начиная с last_pulled_revision и
 * применяет их к локальной БД. Цикл идёт, пока meta.has_more === true.
 * applyChanges сам сдвигает курсор last_pulled_revision = meta.cursor.
 * Неверный курсор или отсутствие прогресса при has_more означает незавершённый обмен.
 */
export const pullChanges = async (
  db: Database = defaultDb,
  session?: SyncSession,
  refreshAlarm?: (uuid: string) => Promise<void>,
): Promise<void> => {
  session?.assertActive()
  let since = await getLastPulledRevision(db)

  for (;;) {
    const response = await withBackoff(() => {
      session?.assertActive()
      return session ? syncApi.getChanges(since, 200, session) : syncApi.getChanges(since)
    })
    session?.assertActive()
    const { cursor, has_more: more } = response.meta
    if (typeof more !== 'boolean' || !Number.isSafeInteger(cursor) || cursor < since || (more && cursor === since)) {
      throw new Error('sync_page_failed')
    }
    try {
      await applyChanges(response, db, session?.assertActive)
    } catch {
      session?.assertActive()
      // Ошибка драйвера может содержать SQL и пользовательские данные.
      throw new Error('sync_page_failed')
    }
    // Only touch OS alarms after the page and its cursor have committed.
    if (refreshAlarm) {
      for (const reminder of response.data.reminders) {
        session?.assertActive()
        await refreshAlarm(reminder.uuid)
      }
    }
    if (!more) return
    since = cursor
  }
}
