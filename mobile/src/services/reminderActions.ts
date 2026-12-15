import * as Notifications from 'expo-notifications'
import type { RemindersRepository } from '@/db/repositories/remindersRepo'
import { parseNotificationData } from './deepLinks'
import { REMINDER_ACTION_COMPLETE, REMINDER_ACTION_SNOOZE_10M } from './notifications'

type Action = {
  kind: typeof REMINDER_ACTION_COMPLETE | typeof REMINDER_ACTION_SNOOZE_10M
  identifier: string
  date: number
  uuid: string
  data: Record<string, unknown>
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

// TaskManager receives the Android Bundle directly. Unlike the UI listener it
// does not run expo-notifications' mapNotificationResponse on content.dataString.
export function parseReminderAction(raw: unknown): Action | null {
  if (!record(raw) || !record(raw.notification)) return null
  const kind = raw.actionIdentifier
  if (kind !== REMINDER_ACTION_COMPLETE && kind !== REMINDER_ACTION_SNOOZE_10M) return null
  const { request, date } = raw.notification
  if (!record(request) || typeof request.identifier !== 'string' || !request.identifier ||
    !record(request.content)) return null
  let data: unknown = request.content.data
  if (!record(data) && typeof request.content.dataString === 'string') {
    try { data = JSON.parse(request.content.dataString) } catch { return null }
  }
  const link = parseNotificationData(data)
  if (!record(data) || link?.type !== 'reminder') return null
  return { kind, identifier: request.identifier, uuid: link.uuid, data,
    date: typeof date === 'number' && Number.isFinite(date) ? date : 0 }
}

type Repository = Pick<RemindersRepository, 'completeReminder' | 'snoozeReminder' | 'getReminderByUuid'>
const pending = new Map<string, Promise<void>>()

async function apply(action: Action, repo: Repository, current: () => boolean): Promise<void> {
  if (!current()) return
  if (action.kind === REMINDER_ACTION_COMPLETE) {
    await repo.completeReminder(action.uuid)
  } else {
    // A native response may be replayed on startup after the task has finished.
    const reminder = await repo.getReminderByUuid(action.uuid)
    if (!current()) return
    const alreadySnoozed = reminder?.snoozedUntil && Date.parse(reminder.snoozedUntil) > action.date
    if (reminder && !reminder.isCompleted && !alreadySnoozed) {
      await repo.snoozeReminder(action.uuid, new Date(Date.now() + 600_000).toISOString())
    }
  }
  // A rejected transaction must leave the notification available for another tap.
  await Notifications.dismissNotificationAsync(action.identifier)
}

/** The Android background task and the mounted listener can receive the same tap. */
export function runReminderAction(action: Action, repo: Repository, current: () => boolean): Promise<void> {
  const key = JSON.stringify([action.data.scope, action.uuid, action.identifier, action.date, action.kind])
  const existing = pending.get(key)
  if (existing) return existing
  const work = apply(action, repo, current).finally(() => pending.delete(key))
  pending.set(key, work)
  return work
}
