import { t, useLanguage } from '@/i18n'
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'

import BaseButton from '@/components/common/BaseButton'
import ReminderForm, { type ReminderFormValues } from '@/components/reminders/ReminderForm'
import { useReminder, useReminders } from '@/hooks/useReminders'
import { exportReminderToCalendar } from '@/services/systemCalendar'
import { askSnooze, confirmCloseReminder } from '@/utils/confirmCloseReminder'

function leaveReminder(): void {
  if (!router.canGoBack()) router.replace('/reminders-tab')
  else router.back()
}

/**
 * Экспортирует сохранённое напоминание в календарь, при успехе передаёт
 * eventId в onExported (сохранение в локальное calendar_event_id) и
 * показывает результат.
 */
const exportAfterSave = async (
  values: ReminderFormValues,
  onExported: (eventId: string) => void,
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
    [{ text: 'OK', onPress: leaveReminder }],
  )
}

export default function ReminderDetailScreen() {
  useLanguage()
  const { uuid } = useLocalSearchParams<{ uuid: string }>()
  const reminderUuid = uuid ?? ''
  const { data: reminder, isLoading } = useReminder(reminderUuid)
  const { updateReminder, deleteReminder, completeReminder, snoozeReminder, setCalendarEventId } = useReminders()

  const handleSubmit = (values: ReminderFormValues): void => {
    updateReminder.mutate(
      {
        uuid: reminderUuid,
        patch: {
          title: values.title,
          remindAt: values.remindAt,
          notes: values.notes.length > 0 ? values.notes : null,
          recurrence: values.recurrence,
        },
      },
      {
        // «Сохранить» закрывает форму; при экспорте — после алерта с результатом.
        onSuccess: () => {
          // Уже экспортированное напоминание форма не помечает на экспорт.
          if (!values.exportToCalendar) {
            leaveReminder()
            return
          }
          void exportAfterSave(values, (eventId) =>
            setCalendarEventId.mutate({ uuid: reminderUuid, calendarEventId: eventId }),
          )
        },
      },
    )
  }

  const confirmDelete = (): void => {
    Alert.alert(t("Удалить напоминание?"), t("Действие нельзя отменить."), [
      { text: t("Отмена"), style: 'cancel' },
      {
        text: t("Удалить"),
        style: 'destructive',
        onPress: () => deleteReminder.mutate(reminderUuid, { onSuccess: leaveReminder }),
      },
    ])
  }

  if (isLoading) {
    return <ActivityIndicator size="large" style={styles.loader} />
  }

  if (!reminder) {
    return (
      <View style={styles.center}>
        <Text style={styles.missing}>{t("Напоминание не найдено")}</Text>
      </View>
    )
  }

  const busy = updateReminder.isPending || completeReminder.isPending || snoozeReminder.isPending || deleteReminder.isPending
  const handleSnooze = (snoozedUntil: string): void => {
    snoozeReminder.mutate({ uuid: reminderUuid, snoozedUntil }, { onSuccess: leaveReminder })
  }

  const handleComplete = (): void => {
    confirmCloseReminder(
      () => completeReminder.mutate(reminderUuid, { onSuccess: leaveReminder }),
      reminder,
      handleSnooze,
    )
  }

  return (
    <ReminderForm
      initialValues={{
        title: reminder.title,
        notes: reminder.notes ?? '',
        remindAt: reminder.remindAt,
        recurrence: reminder.recurrence,
        exportToCalendar: false,
        exportedToCalendar: reminder.calendarEventId != null,
      }}
      submitLabel={t("Сохранить")}
      isSaving={busy}
      onSubmit={handleSubmit}
      onDelete={confirmDelete}
      onBack={leaveReminder}
      footer={
        !reminder.isCompleted ? (
          <View style={styles.extra}>
            <View style={styles.action}>
              <BaseButton label={t("Выполнить")} onPress={handleComplete}
                disabled={busy} loading={completeReminder.isPending} />
            </View>
            <View style={styles.action}>
              <BaseButton label={t("Отложить")} variant="secondary"
                onPress={() => askSnooze(reminder, handleSnooze)}
                disabled={busy} loading={snoozeReminder.isPending} />
            </View>
          </View>
        ) : null
      }
    />
  )
}

const styles = StyleSheet.create({
  loader: { marginTop: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  missing: { fontSize: 16, color: '#71717a' },
  extra: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
})
