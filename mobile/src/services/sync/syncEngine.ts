import { RemindersRepository } from '@/db/repositories/remindersRepo'
import { useSettingsStore } from '@/stores/settingsStore'
import { t } from '@/i18n'
import axios from 'axios'
import { useAuthStore } from '@/stores/authStore'
import { createSyncSession, isSyncEnabled, type SyncSession } from './syncSession'
import { getIsOnline } from '@/services/netStatus'
import { pushChanges } from './pushChanges'
import { pullChanges } from './pullChanges'
import { setLastSyncedAt } from './syncMeta'
import { db } from '@/db/client'

/** Опции запуска синхронизации. */
export interface SyncOptions {
  /** Ручной запуск; настройки и отсутствие сети по-прежнему учитываются. */
  force?: boolean
}

/** Итог одной синхронизации. */
export interface SyncResult {
  ok: boolean
  pushed?: number
  error?: string
  lastSyncedAt?: string
}

type SyncListener = (result: SyncResult) => void

const listeners = new Set<SyncListener>()

/** Текущий промис синхронизации (анти-параллель): null, если не идёт. */
let inFlight: Promise<SyncResult> | null = null
let activeSession: SyncSession | undefined

/** Подписка на завершение синхронизации. Возвращает функцию отписки. */
const onChange = (listener: SyncListener): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const emit = (result: SyncResult): void => {
  listeners.forEach((listener) => listener(result))
}

/** Выполняет push → pull и фиксирует метку времени. Ошибки — наружу. */
const runSync = async (session: SyncSession): Promise<SyncResult> => {
  const database = db
  const pushResult = await pushChanges(database, session)
  session.assertActive()
  const reminders = new RemindersRepository(database)
  await pullChanges(database, session, async (uuid) => {
    try {
      await reminders.refreshSyncedAlarm(uuid)
    } catch {
      session.assertActive()
      // A local scheduling failure cannot roll back a committed sync page.
      useSettingsStore.setState({ notificationsError: t("Не удалось обновить уведомления. Повторите попытку.") })
    }
  })
  session.assertActive()

  const lastSyncedAt = new Date().toISOString()
  await setLastSyncedAt(lastSyncedAt, database)

  return { ok: true, pushed: pushResult?.applied.length ?? 0, lastSyncedAt }
}

const toError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const sync = (_opts: SyncOptions = {}): Promise<SyncResult> => {
  if (inFlight !== null) {
    // A new ON/account must wait for cancellation, then get its own session.
    return activeSession?.signal.aborted && isSyncEnabled()
      ? inFlight.then(() => sync(_opts)) : inFlight
  }

  inFlight = (async (): Promise<SyncResult> => {
    let session: SyncSession | undefined
    try {
      session = createSyncSession()
      activeSession = session
      if (!(await getIsOnline())) return { ok: false, error: 'offline' }
      session.assertActive()
      return await runSync(session)
    } catch (error) {
      if (session && !session.signal.aborted && axios.isAxiosError<{ code?: string }>(error)
        && error.response?.status === 403 && error.response.data?.code === 'sync_disabled') {
        // Only the account gate changed. Keep the device preference and all pending rows.
        const auth = useAuthStore.getState()
        if (auth.token === session.token) {
          useAuthStore.setState({
            syncEnabled: false,
            user: auth.user ? { ...auth.user, sync_enabled: false } : null,
          })
          return { ok: false, error: 'sync_disabled' }
        }
      }
      return { ok: false, error: session?.signal.aborted ? 'sync_cancelled' : toError(error) }
    } finally {
      session?.dispose()
      activeSession = undefined
    }
  })().then((result) => {
    inFlight = null
    emit(result)
    return result
  })
  return inFlight
}

/** Единый движок синхронизации приложения. */
export const syncEngine = {
  sync, onChange,
  stop: async (): Promise<void> => { activeSession?.cancel(); await inFlight },
}
