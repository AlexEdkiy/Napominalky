import { t, useLanguage } from '@/i18n'
import { Alert } from 'react-native'
import { router } from 'expo-router'

import ReminderForm, { type ReminderFormValues } from '@/components/reminders/ReminderForm'
import { useReminders } from '@/hooks/useReminders'
import { exportReminderToCalendar } from '@/services/systemCalendar'

/**
 * Экспортирует созданное напоминание в календарь, при успехе передаёт eventId
 * в onExported (сохранение в локальное calendar_event_id) и уходит назад
 * только после закрытия алерта — чтобы пользователь увидел результат экспорта.
 */
const exportThenGoBack = async (
  values: ReminderFormValues,
  onExported: (eventId: string) => void,
  done: () => void,
): Promise<void> => {
  const eventId = await exportReminderToCalendar({
    title: values.title,
    notes: values.notes.length > 0 ? values.notes : null,
    remind_at: values.remindAt,
  })
  if (eventId !== null) onExported(eventId)
  Alert.alert(
    eventId ? t("Добавлено в календарь") : t("Не удалось"),
    eventId ? t("Напоминание экспортировано.") : t("Нет разрешения или произошла ошибка."),
    [{ text: 'OK', onPress: done }],
  )
}

export default function NewReminderScreen() {
  useLanguage()
  const { createReminder, setCalendarEventId } = useReminders()

  const handleCreated = (values: ReminderFormValues, createdUuid: string, saved: () => void): void => {
    if (values.exportToCalendar) {
      void exportThenGoBack(
        values,
        (eventId) => setCalendarEventId.mutate({ uuid: createdUuid, calendarEventId: eventId }),
        saved,
      )
      return
    }
    saved()
  }

  const handleSubmit = (
    values: ReminderFormValues, saved: () => void, failed: () => void,
  ): void => {
    createReminder.mutate(
      {
        title: values.title,
        remindAt: values.remindAt,
        notes: values.notes.length > 0 ? values.notes : null,
        recurrence: values.recurrence,
      },
      { onSuccess: (created) => handleCreated(values, created.uuid, saved), onError: failed },
    )
  }

  return (
    <ReminderForm
      submitLabel={t("Создать")}
      isSaving={createReminder.isPending}
      onSubmit={handleSubmit}
      onBack={() => router.back()}
    />
  )
}
