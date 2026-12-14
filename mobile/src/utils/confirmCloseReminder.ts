import { t } from '@/i18n'
import { Alert } from 'react-native'

import { nextPendingOccurrence, type RecurrenceType } from '@/utils/recurrence'
import { formatReminderChip } from '@/utils/datetime'
import { snoozeUntil, type SnoozeInterval } from '@/utils/snooze'

export interface ClosableReminder {
  recurrence: RecurrenceType
  remindAt: string
  snoozedUntil?: string | null
}

export const closeReminderMessage = (reminder?: ClosableReminder): string | undefined => {
  if (!reminder || reminder.recurrence === 'none') return undefined
  const next = nextPendingOccurrence(reminder.recurrence, reminder.remindAt)
  if (next === null) return undefined
  return t("Напоминание повторяется: в списке появится следующее — {0}.", [formatReminderChip(next)])
}

export const askSnooze = (reminder: ClosableReminder, save: (date: string) => void): void => {
  const postpone = (interval: SnoozeInterval): void => {
    // Откладывая заранее, нельзя переносить напоминание на более раннее время.
    const scheduled = Date.parse(reminder.snoozedUntil ?? reminder.remindAt)
    const base = new Date(Number.isFinite(scheduled) ? Math.max(Date.now(), scheduled) : Date.now())
    save(snoozeUntil(interval, base))
  }
  Alert.alert(t("На сколько отложить?"), undefined, [
    { text: t("Отмена"), style: 'cancel' },
    { text: t("На 10 минут"), onPress: () => postpone('10m') },
    { text: t("На час"), onPress: () => postpone('1h') },
  ])
}

export const confirmCloseReminder = (
  onConfirm: () => void,
  reminder: ClosableReminder,
  onSnooze: (date: string) => void,
): void => {
  Alert.alert(t("Подтверждаете выполнение?"), closeReminderMessage(reminder), [
    { text: t("Отложить"), onPress: () => askSnooze(reminder, onSnooze) },
    { text: t("Подтверждаю"), onPress: onConfirm },
  ], { cancelable: true })
}
