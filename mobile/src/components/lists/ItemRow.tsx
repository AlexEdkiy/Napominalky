import { t, useLanguage } from '@/i18n'
import React, { useRef } from 'react'
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { Swipeable } from 'react-native-gesture-handler'
import { Ionicons } from '@expo/vector-icons'

import type { RenderDragHandle } from '@/components/lists/ReorderableItems'
import MetaLine from '@/components/lists/ItemRowMetaLine'
import SwipeDeleteAction from '@/components/lists/SwipeDeleteAction'
import type { ListType, ShoppingListItem } from '@/db/repositories/shoppingListsRepo'
import { parseTags } from '@/db/repositories/shoppingListsRepo'
import { useTheme } from '@/theme'
import { typography } from '@/theme/typography'

interface ItemRowProps {
  dragHandle?: RenderDragHandle
  dragging?: boolean
  onIncreaseQuantity?: ((uuid: string) => void) | undefined
  item: ShoppingListItem
  listType: ListType
  showStatus?: boolean
  onToggle: (uuid: string, checked: boolean) => void
  /** Тап по бейджу статуса пункта (только tasks) — открыть меню смены. */
  onOpenStatus?: ((uuid: string) => void) | undefined
  /** Количество комментариев треда пункта (жёлтый чип в мета-строке при > 0). */
  commentsCount?: number
  /** Тап по чипу/иконке комментариев — открыть тред пункта (один тап). */
  onOpenComments?: (uuid: string) => void
  /**
   * Тап по иконке «допатрибуты» (или названию) — открыть единую шторку
   * AttributesSheet пункта. Раскрытия строки инлайн больше нет.
   */
  onOpenAttributes?: ((uuid: string) => void) | undefined
  /**
   * Подтверждённое удаление из свайп-действия: свайп влево открывает кнопку
   * «Удалить», тап по ней = подтверждение (без Alert). Без пропа свайпа нет.
   */
  onSwipeDelete?: ((uuid: string) => void) | undefined
}

const ItemRowComponent: React.FC<ItemRowProps> = ({
  item,
  dragHandle,
  dragging = false,
  onIncreaseQuantity,
  listType,
  showStatus = true,
  onToggle,
  onOpenStatus,
  commentsCount = 0,
  onOpenComments,
  onOpenAttributes,
  onSwipeDelete,
}) => {
  useLanguage()
  const { colors } = useTheme()
  const swipeableRef = useRef<Swipeable | null>(null)
  const accentColor = listType === 'tasks' ? colors.amber : colors.accent
  const accentBg = listType === 'tasks' ? colors.amberBg : colors.accentSoftBg
  const checkboxRadius = listType === 'tasks' ? 10 : 7
  const isTask = listType === 'tasks'
  // Инвариант done ⇔ is_checked; для tasks приоритет у status (зачёркивание).
  const done = isTask ? item.status === 'done' : item.isChecked
  const tags = parseTags(item.tags)
  const hasDeadlineChip = listType === 'tasks' && item.deadline != null
  const hasLink = item.link !== null && item.link.length > 0
  // 5: точка-индикатор на иконке «допатрибуты» — есть хоть один атрибут
  const hasAttributes =
    item.deadline != null || item.reminderAt !== null || hasLink || tags.length > 0
  const hasMetaIndicator = item.reminderAt !== null || hasLink
  const hasMetaLine =
    (isTask && showStatus) || hasDeadlineChip || hasMetaIndicator || tags.length > 0 || commentsCount > 0

  // Свайп влево = inline-подтверждение: удаляет только тап по кнопке «Удалить».
  const handleSwipeDelete = (): void => {
    swipeableRef.current?.close()
    onSwipeDelete?.(item.uuid)
  }

  const swipeProps = onSwipeDelete === undefined ? {} : {
    renderRightActions: () => (
      <SwipeDeleteAction itemName={item.name} onConfirm={handleSwipeDelete} />
    ),
  }

  const accent = <View pointerEvents="none" style={[
    styles.accent,
    { backgroundColor: accentColor, opacity: dragging ? 1 : done ? 0.4 : 1 },
    dragging && styles.accentGrabbed,
  ]} />

  return (
    <Swipeable
      ref={swipeableRef}
      enabled={!dragging}
      {...swipeProps}
      overshootRight={false}
      friction={2}
      rightThreshold={40}
      containerStyle={styles.swipeContainer}
    >
    <View style={[styles.wrapper, { backgroundColor: colors.surface }]}>
      <View style={styles.row}>
        {dragHandle ? dragHandle(accent) : accent}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: done }}
          accessibilityLabel={t("Отметить {0}", [item.name])}
          onPress={() => onToggle(item.uuid, !done)}
          style={styles.checkboxTap}
        >
          <View style={[
            styles.checkbox,
            {
              borderRadius: checkboxRadius,
              backgroundColor: done ? accentColor : 'transparent',
              borderColor: done ? accentColor : colors.textTertiary,
            },
          ]}>
            {done && <Ionicons name="checkmark" size={14} color="#fff" />}
          </View>
        </Pressable>
        {/* Название и метаданные — одна колонка, действия справа от неё. */}
        <View style={styles.main}>
          <View style={styles.headline}>
            <Pressable
              style={styles.nameTap}
              onPress={onOpenAttributes !== undefined ? () => onOpenAttributes(item.uuid) : undefined}
              accessibilityRole="button"
              accessibilityLabel={item.name}
            >
              <Text numberOfLines={1} style={[
                styles.name,
                { color: done ? colors.textTertiary : colors.textPrimary },
                done && styles.nameDone,
              ]}>
                {item.name}
              </Text>
            </Pressable>
            {listType === 'goods' && (
              <View style={[styles.quantity, { backgroundColor: accentBg }]}>
                <Text style={[styles.chipText, { color: accentColor }]}>×{item.quantity}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("Увеличить количество: {0}", [item.name])}
                  disabled={!onIncreaseQuantity || item.quantity >= 9999}
                  style={styles.quantityPlus}
                  onPress={() => onIncreaseQuantity?.(item.uuid)}
                >
                  <Ionicons name="add" size={22} color={accentColor} />
                </Pressable>
              </View>
            )}
          </View>
          {hasMetaLine && (
            <MetaLine
              item={item}
              isTask={isTask}
              showStatus={showStatus}
              tags={tags}
              accentColor={accentColor}
              accentBg={accentBg}
              commentsCount={commentsCount}
              onOpenStatus={onOpenStatus}
              onOpenComments={onOpenComments}
            />
          )}
        </View>
        <RowControls
          uuid={item.uuid}
          hasAttributes={hasAttributes}
          commentsCount={commentsCount}
          onOpenComments={onOpenComments}
          onOpenAttributes={onOpenAttributes}
        />
      </View>
    </View>
    </Swipeable>
  )
}

// ---- RowControls ------------------------------------------------------------

interface RowControlsProps {
  uuid: string
  hasAttributes: boolean
  commentsCount: number
  onOpenComments: ((uuid: string) => void) | undefined
  onOpenAttributes: ((uuid: string) => void) | undefined
}

/**
 * Правые контролы строки (вместо шеврона): серая иконка комментариев (только
 * когда треда ещё нет — при commentsCount > 0 вход живёт жёлтым чипом в
 * мета-строке) + иконка «допатрибуты» с жёлтой точкой при заданных атрибутах.
 */
const RowControls: React.FC<RowControlsProps> = ({
  uuid,
  hasAttributes,
  commentsCount,
  onOpenComments,
  onOpenAttributes,
}) => {
  useLanguage()
  const { colors } = useTheme()
  return (
    <View style={styles.controls}>
      {onOpenComments !== undefined && commentsCount === 0 && (
        <Pressable
          onPress={() => onOpenComments(uuid)}
          accessibilityRole="button"
          accessibilityLabel={t("Комментарии")}
          style={styles.controlBtn}
        >
          <Ionicons name="chatbubble-outline" size={16} color={colors.textTertiary} />
        </Pressable>
      )}
      {onOpenAttributes !== undefined && (
        <Pressable
          onPress={() => onOpenAttributes(uuid)}
          accessibilityRole="button"
          accessibilityLabel={t("Допатрибуты")}
          style={styles.controlBtn}
        >
          <Ionicons name="options-outline" size={16} color={colors.textTertiary} />
          {hasAttributes && (
            <View
              testID="item-attributes-dot"
              style={[styles.dot, { backgroundColor: colors.amber }]}
            />
          )}
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  // Отступ между плашками — на контейнере Swipeable: красная зона действия
  // не просвечивает в межстрочном зазоре (actions рендерятся под строкой).
  swipeContainer: { marginBottom: 2 },
  wrapper: {
    borderRadius: 14,
    overflow: Platform.OS === 'ios' ? 'visible' : 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingRight: 8,
  },
  accent: {
    width: 4,
    alignSelf: 'stretch',
    borderTopLeftRadius: 14,
    borderBottomLeftRadius: 14,
  },
  accentGrabbed: { width: 8 },
  checkboxTap: {
    width: 32, height: 44, marginRight: 4, flexShrink: 0,
    alignItems: 'center', justifyContent: 'center',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  main: { flex: 1, minWidth: 0, paddingVertical: 12 },
  headline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  nameTap: { flex: 1, minWidth: 0, minHeight: 24, justifyContent: 'center' },
  name: { ...typography.body, flexShrink: 1 },
  nameDone: { textDecorationLine: 'line-through' },
  chipText: { ...typography.bodySm, fontSize: 12, fontWeight: '600' },
  quantity: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, paddingLeft: 6 },
  quantityPlus: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  controls: { flexDirection: 'row', alignItems: 'center', marginLeft: 4 },
  controlBtn: { width: 32, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute',
    top: 9,
    right: 5,
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
})

// 3.5: memo — ввод в одном пункте не перерисовывает остальные строки списка
const ItemRow = React.memo(ItemRowComponent)

export default ItemRow
