import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import * as TaskManager from 'expo-task-manager'
import * as Notifications from 'expo-notifications'
import { getAccountDatabase, GUEST_OWNER } from '@/db/accountStorage'
import { remindersRepo, RemindersRepository } from '@/db/repositories/remindersRepo'
import { useLanguageStore } from '@/i18n'
import { ACCOUNT_KEY, TOKEN_KEY, useAuthStore } from '@/stores/authStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { notificationBelongsToSession, rescheduleReminder } from './notifications'
import { parseReminderAction, runReminderAction } from './reminderActions'

const TASK = 'napominalky-reminder-actions'

// Never use a database name or account ID supplied by the notification to open a file.
async function savedOwner(): Promise<string | null> {
  const token = await SecureStore.getItemAsync(TOKEN_KEY)
  const account = await SecureStore.getItemAsync(ACCOUNT_KEY)
  if (!token) return account ? null : GUEST_OWNER
  return account && account !== GUEST_OWNER ? account : null
}

export async function handleBackgroundAction(payload: unknown): Promise<void> {
  const action = parseReminderAction(payload)
  if (!action || typeof action.data.scope !== 'string' || !action.data.scope) return
  const auth = useAuthStore.getState()
  if (auth.isSwitching) return
  if (auth.isHydrated) {
    await runReminderAction(action, remindersRepo, () => notificationBelongsToSession(action.data))
    return
  }

  // With no React tree, DbProvider has not selected a database. Keep the
  // background connection local so a tap cannot log anyone in or switch the UI.
  const owner = await savedOwner()
  if (!owner) return
  if (!useSettingsStore.getState().isHydrated) await useSettingsStore.getState().hydrate()
  if (!useSettingsStore.getState().notificationsEnabled) return
  if (!useLanguageStore.getState().isHydrated) await useLanguageStore.getState().hydrate()
  const storage = await getAccountDatabase(owner)
  if (storage.owner !== owner || storage.name !== action.data.scope || await savedOwner() !== owner) return
  const current = () => {
    const session = useAuthStore.getState()
    return !session.isSwitching && useSettingsStore.getState().notificationsEnabled &&
      (!session.isHydrated || notificationBelongsToSession(action.data))
  }
  const repo = new RemindersRepository(storage.db, (reminder, oldId) =>
    rescheduleReminder(reminder, oldId, () => reminder.scope === storage.name && current()))
  await runReminderAction(action, repo, current)
}

if (Platform.OS === 'android') {
  TaskManager.defineTask<Notifications.NotificationTaskPayload>(TASK, async ({ data, error }) => {
    if (!error) await handleBackgroundAction(data)
  })
  void TaskManager.isTaskRegisteredAsync(TASK)
    .then(registered => registered ? null : Notifications.registerTaskAsync(TASK))
    .catch(() => { console.warn('Android reminder action task registration failed') })
}
