import { favoritesFirst } from '@/utils/favorites'
import { t, useLanguage } from '@/i18n'
import React, { useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { router } from 'expo-router'

import DarkHeader from '@/components/ui/DarkHeader'
import ListCard from '@/components/lists/ListCard'
import type { ListType, ShoppingList } from '@/db/repositories/shoppingListsRepo'
import { useNearestDeadlines, useShoppingLists } from '@/hooks/useShoppingLists'
import { useSyncEngine } from '@/hooks/useSyncEngine'
import { useTheme } from '@/theme'
import { typography } from '@/theme/typography'
import { formatDeadlineChip } from '@/utils/datetime'

type FilterTab = 'all' | ListType

interface TabConfig {
  key: FilterTab
  label: string
  dotColor?: string
}

const TABS: readonly TabConfig[] = [
  { key: 'all', label: 'Все' },
  { key: 'goods', label: 'Купить' },
  { key: 'tasks', label: 'Сделать' },
]

const filterLists = (lists: ShoppingList[], tab: FilterTab): ShoppingList[] => {
  if (tab === 'all') return lists
  return lists.filter((l) => l.type === tab)
}

const filterByTitle = (lists: ShoppingList[], q: string): ShoppingList[] => {
  const query = q.trim().toLowerCase()
  if (query.length === 0) return lists
  return lists.filter((l) => l.title.toLowerCase().includes(query))
}

const formatDeadlineLabel = (deadline: string | null): string | null => {
  if (deadline === null) return null
  return formatDeadlineChip(deadline)
}

export default function ListsScreen(): React.JSX.Element {
  useLanguage()
  const { colors } = useTheme()
  const { lists, isLoading, isError } = useShoppingLists()
  const deadlinesMap = useNearestDeadlines()
  const { isSyncing, syncNow } = useSyncEngine()
  const [activeTab, setActiveTab] = useState<FilterTab>('all')
  const [search, setSearch] = useState('')

  const goodsCount = lists.filter((l) => l.type === 'goods').length
  const tasksCount = lists.filter((l) => l.type === 'tasks').length
  const counts: Record<FilterTab, number> = {
    all: lists.length,
    goods: goodsCount,
    tasks: tasksCount,
  }

  const filtered = favoritesFirst(filterByTitle(filterLists(lists, activeTab), search))

  const handleOpen = (uuid: string): void => {
    router.push(`/lists/${uuid}`)
  }

  const handleAvatarPress = (): void => {
    router.push('/(tabs)/profile')
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.screenBg }]}>
      <DarkHeader
        title={t("Задачи")}
        onAvatarPress={handleAvatarPress}
        collapsibleSearch
        searchValue={search}
        onSearchChange={setSearch}
        onGlobalSearch={(q) => router.push({ pathname: '/search', params: { q } })}
      />

      <FilterTabs
        tabs={TABS}
        active={activeTab}
        counts={counts}
        onSelect={setActiveTab}
        accentColor={colors.accent}
        amberColor={colors.amber}
      />

      {isLoading ? (
        <ActivityIndicator size="large" color={colors.accent} style={styles.loader} />
      ) : isError ? (
        <ErrorState color={colors.danger} />
      ) : (
        <FlatList
          testID="lists-flatlist"
          data={filtered}
          keyExtractor={(item) => item.uuid}
          refreshControl={
            <RefreshControl
              testID="lists-refresh-control"
              refreshing={isSyncing}
              onRefresh={syncNow}
              tintColor={colors.accent}
              colors={[colors.accent]}
            />
          }
          renderItem={({ item, index }) => (
            <View
              style={[
                styles.cardWrapper,
                { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                index === 0 && styles.cardFirst,
                index === filtered.length - 1 && styles.cardLast,
              ]}
            >
              <ListCard
                list={item}
                onPress={handleOpen}
                nearestDeadline={
                  item.type === 'tasks'
                    ? formatDeadlineLabel(deadlinesMap.get(item.uuid) ?? null)
                    : null
                }
              />
              {index < filtered.length - 1 && (
                <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />
              )}
            </View>
          )}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <EmptyState color={colors.textSecondary} hasSearch={search.trim().length > 0} />
          }
        />
      )}
    </View>
  )
}

interface FilterTabsProps {
  tabs: readonly TabConfig[]
  active: FilterTab
  counts: Record<FilterTab, number>
  onSelect: (tab: FilterTab) => void
  accentColor: string
  amberColor: string
}

const FilterTabs: React.FC<FilterTabsProps> = ({
  tabs,
  active,
  counts,
  onSelect,
  accentColor,
  amberColor,
}) => {
  useLanguage()
  const { colors } = useTheme()
  const dotColors: Record<FilterTab, string | undefined> = {
    all: undefined,
    goods: accentColor,
    tasks: amberColor,
  }

  const underlineColors: Record<FilterTab, string> = {
    all: accentColor,
    goods: accentColor,
    tasks: amberColor,
  }

  return (
    <View style={[styles.tabsRow, { borderBottomColor: colors.borderSubtle }]}>
      {tabs.map((tab) => {
        const isActive = tab.key === active
        const dot = dotColors[tab.key]
        const underline = underlineColors[tab.key]
        return (
          <Pressable
            key={tab.key}
            onPress={() => onSelect(tab.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            style={[styles.tab, isActive && { borderBottomColor: underline }]}
          >
            {dot !== undefined && (
              <View style={[styles.dot, { backgroundColor: dot }]} />
            )}
            <Text
              style={[
                styles.tabLabel,
                { color: isActive ? colors.textPrimary : colors.textSecondary },
              ]}
            >
              {t(tab.label)}
            </Text>
            <View style={[styles.countBadge, { backgroundColor: colors.borderSubtle }]}>
              <Text style={[styles.countText, { color: colors.textSecondary }]}>
                {counts[tab.key]}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

interface EmptyStateProps {
  color: string
  hasSearch: boolean
}

const EmptyState: React.FC<EmptyStateProps> = ({ color, hasSearch }) => (
  <View style={styles.empty}>
    <Text style={[styles.emptyTitle, { color }]}>
      {hasSearch ? t("Ничего не найдено") : t("Задач пока нет")}
    </Text>
    <Text style={[styles.emptyHint, { color }]}>
      {hasSearch ? t("Попробуйте изменить запрос") : t("Нажмите «+», чтобы создать первый")}
    </Text>
  </View>
)

const ErrorState: React.FC<{ color: string }> = ({ color }) => (
  <View style={styles.empty}>
    <Text style={[styles.emptyTitle, { color }]}>{t("Ошибка загрузки")}</Text>
  </View>
)

const styles = StyleSheet.create({
  container: { flex: 1 },
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    marginBottom: 16,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 10,
    marginRight: 20,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  tabLabel: { ...typography.bodySm, fontWeight: '600' },
  countBadge: {
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  countText: { fontSize: 11, fontWeight: '700' },
  loader: { marginTop: 32 },
  list: { paddingHorizontal: 16, paddingBottom: 24 },
  cardWrapper: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  cardFirst: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
  },
  cardLast: {
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    borderBottomWidth: 1,
    marginBottom: 12,
  },
  divider: { height: 1, marginLeft: 68 },
  empty: { alignItems: 'center', paddingTop: 64, gap: 8 },
  emptyTitle: { ...typography.cardTitle },
  emptyHint: { ...typography.body },
})
