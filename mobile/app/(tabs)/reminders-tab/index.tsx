import { t, useLanguage } from '@/i18n'
import { useState } from 'react'
import {
  ActivityIndicator,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { router } from 'expo-router'

import DarkHeader from '@/components/ui/DarkHeader'
import ReminderListItem from '@/components/reminders/ReminderListItem'
import ReminderSegmentedFilter, {
  type ReminderSegment,
} from '@/components/reminders/ReminderSegmentedFilter'
import { useReminders } from '@/hooks/useReminders'
import { useTheme } from '@/theme'
import { typography } from '@/theme/typography'
import { confirmCloseReminder } from '@/utils/confirmCloseReminder'
import { groupPlanned, overdueLabel, splitByOverdue } from '@/utils/reminderGrouping'
import type { Reminder } from '@/db/repositories/remindersRepo'

interface ListSection {
  title: string
  data: Reminder[]
}

const EMPTY_TEXT: Record<ReminderSegment, { title: string; hint: string }> = {
  overdue: { title: 'Нет просроченных', hint: 'Все напоминания под контролем' },
  planned: { title: 'Ничего не запланировано', hint: 'Создайте напоминание кнопкой «+»' },
}

const filterByTitle = (items: Reminder[], q: string): Reminder[] => {
  const query = q.trim().toLowerCase()
  if (query.length === 0) return items
  return items.filter((i) => i.title.toLowerCase().includes(query))
}

export default function RemindersScreen(): React.JSX.Element {
  useLanguage()
  const { colors } = useTheme()
  const [segment, setSegment] = useState<ReminderSegment>('overdue')
  const [search, setSearch] = useState('')
  const { reminders, isLoading, completeReminder, snoozeReminder } = useReminders({ status: 'pending' })

  const now = new Date()
  const { overdue, planned } = splitByOverdue(filterByTitle(reminders, search), now)
  // По макету над карточками просроченных есть секционный лейбл «ПРОСРОЧЕННЫЕ»
  // (uppercase даёт typography.sectionLabel).
  const selected = segment === 'overdue' ? overdue : planned
  const favorites = selected.filter((r) => r.isFavorite)
  const rest = selected.filter((r) => !r.isFavorite)
  const regularSections: ListSection[] = segment === 'overdue'
    ? (rest.length > 0 ? [{ title: t("Просроченные"), data: rest }] : [])
    : groupPlanned(rest, now)
  const sections = [...(favorites.length ? [{ title: t("Избранное"), data: favorites }] : []), ...regularSections]
  const empty = EMPTY_TEXT[segment]

  const handleOpen = (uuid: string): void => {
    router.push(`/reminders/${uuid}`)
  }

  const handleComplete = (uuid: string): void => {
    const reminder = reminders.find((r) => r.uuid === uuid)
    if (!reminder || completeReminder.isPending || snoozeReminder.isPending) return
    confirmCloseReminder(() => completeReminder.mutate(uuid), reminder, (snoozedUntil) => {
      snoozeReminder.mutate({ uuid, snoozedUntil })
    })
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.screenBg }]}>
      <DarkHeader
        title={t("Напоминания")}
        onAvatarPress={() => router.push('/(tabs)/profile')}
        onCalendarPress={() => router.push('/reminders-tab/calendar')}
        collapsibleSearch
        searchValue={search}
        onSearchChange={setSearch}
        onGlobalSearch={(q) => router.push({ pathname: '/search', params: { q } })}
      />

      <View style={styles.filterWrap}>
        <ReminderSegmentedFilter
          active={segment}
          overdueCount={overdue.length}
          plannedCount={planned.length}
          onChange={setSegment}
        />
      </View>

      {isLoading ? (
        <ActivityIndicator size="large" color={colors.accent} style={styles.loader} />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.uuid}
          renderItem={({ item }) => (
            <ReminderListItem
              reminder={item}
              overdueText={segment === 'overdue' ? overdueLabel(item.snoozedUntil ?? item.remindAt, now) : null}
              tone={segment === 'overdue' ? 'overdue' : 'planned'}
              onPress={handleOpen}
              onComplete={handleComplete}
            />
          )}
          renderSectionHeader={({ section }) => (
            section.title.length > 0 ? (
              <Text
                testID="reminders-section-title"
                style={[styles.sectionTitle, { color: colors.textSecondary }]}
              >
                {section.title}
              </Text>
            ) : null
          )}
          stickySectionHeadersEnabled={false}
          // Секций мало и карточки лёгкие: рендерим первую порцию целиком,
          // чтобы «Позже» не появлялась с задержкой при переключении сегмента.
          initialNumToRender={24}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
                {t(empty.title)}
              </Text>
              <Text style={[styles.emptyHint, { color: colors.textSecondary }]}>
                {t(empty.hint)}
              </Text>
            </View>
          }
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  filterWrap: { marginHorizontal: 16, marginTop: 12 },
  loader: { marginTop: 32 },
  listContent: { padding: 16, paddingBottom: 96, gap: 10 },
  sectionTitle: {
    ...typography.sectionLabel,
    marginTop: 8,
    marginBottom: 2,
  },
  empty: { alignItems: 'center', paddingTop: 56, gap: 8 },
  emptyTitle: { ...typography.cardTitle },
  emptyHint: { ...typography.body },
})
