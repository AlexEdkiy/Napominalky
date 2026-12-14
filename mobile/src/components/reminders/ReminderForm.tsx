import { useKeyboardFrame } from '@/hooks/useKeyboardFrame'
import { useEditorScroll } from '@/hooks/useEditorScroll'
import { t, useLanguage } from '@/i18n'
import React, { useState } from 'react'
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useNavigation, usePreventRemove } from '@react-navigation/core'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ExportCalendarRow from '@/components/reminders/ExportCalendarRow'
import ReminderDateCard from '@/components/reminders/ReminderDateCard'
import { isValidIso } from '@/utils/datetime'
import { RECURRENCE_TYPES, type RecurrenceType } from '@/utils/recurrence'
import { useTheme, type ColorPalette } from '@/theme'
import { typography } from '@/theme/typography'

export interface ReminderFormValues {
  title: string
  notes: string
  remindAt: string
  recurrence: RecurrenceType
  exportToCalendar: boolean
  /** Уже экспортировано в системный календарь (calendar_event_id != null). */
  exportedToCalendar: boolean
}

interface ReminderFormProps {
  initialValues?: ReminderFormValues
  submitLabel?: string
  isSaving?: boolean
  onSubmit: (values: ReminderFormValues) => void
  onDelete?: () => void
  onBack?: () => void
  /** Дополнительные действия экрана (напр. «Выполнить»/«Отложить» на экране редактирования). */
  footer?: React.ReactNode
}

const RECURRENCE_LABELS: Record<RecurrenceType, string> = {
  none: 'Без повтора',
  daily: 'Ежедневно',
  weekly: 'Еженедельно',
  monthly: 'Ежемесячно',
}

const emptyValues: ReminderFormValues = {
  title: '',
  notes: '',
  remindAt: '',
  recurrence: 'none',
  exportToCalendar: false,
  exportedToCalendar: false,
}

/** Диалог при уходе с несохранёнными изменениями. */
const confirmLeave = (canSave: boolean, onSave: () => void, onDiscard: () => void): void => {
  if (canSave) {
    Alert.alert(t("Сохранить изменения?"), t("Есть несохранённые изменения."), [
      { text: t("Отмена"), style: 'cancel' },
      { text: t("Не сохранять"), style: 'destructive', onPress: onDiscard },
      { text: t("Сохранить"), onPress: onSave },
    ])
    return
  }
  Alert.alert(t("Сохранить изменения?"), t("Заполните заголовок и дату, чтобы сохранить."), [
    { text: t("Отмена"), style: 'cancel' },
    { text: t("Не сохранять"), style: 'destructive', onPress: onDiscard },
  ])
}

const ReminderForm: React.FC<ReminderFormProps> = ({
  initialValues,
  submitLabel = t("Создать"),
  isSaving = false,
  onSubmit,
  onDelete,
  onBack,
  footer,
}) => {
  useLanguage()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation()
  const { frameProps, overlap, keyboardOpen } = useKeyboardFrame()
  const editor = useEditorScroll()
  const start = initialValues ?? emptyValues
  const [title, setTitle] = useState(start.title)
  const [notes, setNotes] = useState(start.notes)
  const [remindAt, setRemindAt] = useState(start.remindAt)
  const [recurrence, setRecurrence] = useState<RecurrenceType>(start.recurrence)
  const [exportToCalendar, setExportToCalendar] = useState(start.exportToCalendar)
  const [baseline, setBaseline] = useState(start)
  const exportedToCalendar = start.exportedToCalendar

  const headerTitle = initialValues === undefined
    ? t("Новое напоминание")
    : (initialValues.title.trim().length > 0 ? initialValues.title : t("Напоминание"))

  const remindAtValid = remindAt.trim().length > 0 && isValidIso(remindAt)
  const canSubmit = title.trim().length > 0 && remindAtValid

  // Экспорт в календарь не влияет на dirty: он не хранится на сервере.
  const isDirty =
    title !== baseline.title ||
    notes !== baseline.notes ||
    remindAt !== baseline.remindAt ||
    recurrence !== baseline.recurrence

  const handleSubmit = (): void => {
    if (!canSubmit) return
    // Уже экспортированное напоминание повторно не экспортируем.
    const wantsExport = exportedToCalendar ? false : exportToCalendar
    setBaseline({ title, notes, remindAt, recurrence, exportToCalendar, exportedToCalendar })
    onSubmit({
      title: title.trim(),
      notes: notes.trim(),
      remindAt,
      recurrence,
      exportToCalendar: wantsExport,
      exportedToCalendar,
    })
  }

  usePreventRemove(isDirty, ({ data }) => {
    const leave = (): void => navigation.dispatch(data.action)
    confirmLeave(
      canSubmit,
      () => {
        handleSubmit()
        leave()
      },
      leave,
    )
  })

  return (
    <View {...frameProps} style={[styles.root, { backgroundColor: colors.screenBg, paddingBottom: overlap }]}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t("Назад")}
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </Pressable>
        <Text numberOfLines={1} style={[styles.headerTitle, { color: colors.textPrimary }]}>
          {headerTitle}
        </Text>
        {footer && onBack ? (
          <Pressable onPress={onBack} accessibilityRole="button" hitSlop={8}>
            <Text style={{ color: colors.accentDark }}>{t("Отмена")}</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.flex}>
        <ScrollView
          testID="reminder-scroll"
          {...editor.scroll}
          style={styles.flex}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          <AboutSection
            editor={editor}
            title={title}
            notes={notes}
            onTitleChange={setTitle}
            onNotesChange={setNotes}
            colors={colors}
          />

          <WhenSection remindAt={remindAt} onChange={setRemindAt} colors={colors} />

          <RecurrenceSection value={recurrence} onChange={setRecurrence} colors={colors} />

          <ExportCalendarRow
            exported={exportedToCalendar}
            checked={exportToCalendar}
            onToggle={() => setExportToCalendar((value) => !value)}
            colors={colors}
          />

          {onDelete ? (
            <Pressable
              onPress={onDelete}
              accessibilityRole="button"
              accessibilityLabel={t("Удалить")}
              style={styles.deleteBtn}
            >
              <Text style={[typography.body, { color: colors.danger }]}>{t("Удалить")}</Text>
            </Pressable>
          ) : null}

        </ScrollView>

        <View
          style={[
            styles.bottomBar,
            { backgroundColor: colors.screenBg, paddingBottom: keyboardOpen ? 12 : insets.bottom + 12 },
          ]}
        >
          {!isDirty && !keyboardOpen ? footer : null}
          <Pressable
            onPress={handleSubmit}
            accessibilityRole="button"
            accessibilityLabel={submitLabel}
            disabled={isSaving || !canSubmit}
            style={({ pressed }) => [
              styles.createBtn,
              { backgroundColor: canSubmit && !isSaving ? colors.accent : colors.textFaint },
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="checkmark-circle" size={22} color="#FFFFFF" />
            <Text style={[typography.buttonLabel, styles.createBtnLabel]}>{submitLabel}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

// ---- Секции -----------------------------------------------------------------

interface SectionHeadingProps {
  dotColor: string
  title: string
  colors: ColorPalette
  testID?: string
}

const SectionHeading: React.FC<SectionHeadingProps> = ({ dotColor, title, colors, testID }) => (
  <View style={styles.sectionHeading}>
    <View testID={testID} style={[styles.dot, { backgroundColor: dotColor }]} />
    <Text style={[typography.cardTitle, styles.sectionTitle, { color: colors.textPrimary }]}>{title}</Text>
  </View>
)

interface FieldLabelProps {
  text: string
  color: string
}

const FieldLabel: React.FC<FieldLabelProps> = ({ text, color }) => (
  <Text style={[typography.inputLabel, styles.fieldLabel, { color }]}>{text}</Text>
)

interface AboutSectionProps {
  editor: ReturnType<typeof useEditorScroll>
  title: string
  notes: string
  onTitleChange: (value: string) => void
  onNotesChange: (value: string) => void
  colors: ColorPalette
}

const AboutSection: React.FC<AboutSectionProps> = ({ editor, title, notes, onTitleChange, onNotesChange, colors }) => {
  const notesRef = React.useRef<TextInput>(null)
  return (
    <View style={styles.section}>
      <SectionHeading dotColor={colors.accent} title={t("О чём напомнить")} colors={colors} testID="dot-about" />
      <View
        testID="about-card"
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
      >
        <View style={styles.fieldBlock}>
          <FieldLabel text={t("ЗАГОЛОВОК")} color={colors.textTertiary} />
          <TextInput
            {...editor.title}
            value={title}
            onChangeText={onTitleChange}
            placeholder={t("Например, Стирка")}
            placeholderTextColor={colors.textTertiary}
            style={[styles.titleInput, { color: colors.textPrimary }]}
            multiline
            scrollEnabled
            submitBehavior="submit"
            onSubmitEditing={() => notesRef.current?.focus()}
            returnKeyType="next"
            accessibilityLabel={t("Заголовок напоминания")}
          />
        </View>
        <View testID="about-card-divider" style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />
        <View style={styles.fieldBlock} onLayout={editor.onBodyLayout}>
          <FieldLabel text={t("ЗАМЕТКА")} color={colors.textTertiary} />
          <TextInput
            ref={notesRef}
            {...editor.body}
            value={notes}
            onChangeText={onNotesChange}
            placeholder={t("Добавьте детали")}
            placeholderTextColor={colors.textTertiary}
            multiline
            style={[styles.notesInput, { color: colors.textSecondary, maxHeight: Math.max(56, Math.min(150, (editor.maxHeight ?? 230) - 80)) }]}
            textAlignVertical="top"
            accessibilityLabel={t("Заметка к напоминанию")}
          />
        </View>
      </View>
    </View>
  )
}

interface WhenSectionProps {
  remindAt: string
  onChange: (iso: string) => void
  colors: ColorPalette
}

const WhenSection: React.FC<WhenSectionProps> = ({ remindAt, onChange, colors }) => (
  <View style={styles.section}>
    <SectionHeading dotColor={colors.amber} title={t("Когда напомнить")} colors={colors} testID="dot-when" />
    <ReminderDateCard value={remindAt} onChange={onChange} />
  </View>
)

interface RecurrenceSectionProps {
  value: RecurrenceType
  onChange: (value: RecurrenceType) => void
  colors: ColorPalette
}

const RecurrenceSection: React.FC<RecurrenceSectionProps> = ({ value, onChange, colors }) => (
  <View style={styles.section}>
    <SectionHeading dotColor={colors.accent} title={t("Повтор")} colors={colors} testID="dot-recurrence" />
    <View accessibilityRole="radiogroup" testID="recurrence-row" style={styles.recurrenceRow}>
      {RECURRENCE_TYPES.map((type) => (
        <RecurrenceOption
          key={type}
          type={type}
          active={type === value}
          onSelect={onChange}
          colors={colors}
        />
      ))}
    </View>
  </View>
)

interface RecurrenceOptionProps {
  type: RecurrenceType
  active: boolean
  onSelect: (value: RecurrenceType) => void
  colors: ColorPalette
}

const RecurrenceOption: React.FC<RecurrenceOptionProps> = ({ type, active, onSelect, colors }) => (
  <Pressable
    accessibilityRole="radio"
    accessibilityState={{ selected: active }}
    accessibilityLabel={t(RECURRENCE_LABELS[type] ?? '')}
    onPress={() => onSelect(type)}
    style={({ pressed }) => [styles.recOption, pressed && styles.pressed]}
  >
    <View style={[styles.radioOuter, { borderColor: active ? colors.accent : colors.borderInput }]}>
      {active ? (
        <View testID={`radio-dot-${type}`} style={[styles.radioInner, { backgroundColor: colors.accent }]} />
      ) : null}
    </View>
    <Text
      numberOfLines={2}
      style={[styles.recOptionLabel, { color: active ? colors.accentDark : colors.textSecondary }]}
    >
      {t(RECURRENCE_LABELS[type] ?? '')}
    </Text>
  </Pressable>
)

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...typography.h2,
    flex: 1,
    fontSize: 24,
    fontWeight: '900',
  },
  content: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 8, gap: 18 },
  section: { gap: 10 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  // Метрики плашки = FeedCard главного экрана: тонкая рамка, radius 16,
  // padding 13, без тени.
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 13,
    overflow: 'hidden',
  },
  fieldBlock: { gap: 4 },
  fieldLabel: { fontSize: 11, letterSpacing: 0.7 },
  titleInput: { maxHeight: 60, fontSize: 17, fontWeight: '700', padding: 0 },
  divider: { height: 1, marginVertical: 12 },
  notesInput: { fontSize: 15, minHeight: 56, padding: 0 },
  recurrenceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  recOption: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 4 },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: { width: 10, height: 10, borderRadius: 5 },
  recOptionLabel: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
  bottomBar: { paddingHorizontal: 18, paddingTop: 8, gap: 8 },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 56,
    borderRadius: 16,
    shadowColor: '#0D9488',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  createBtnLabel: { color: '#FFFFFF' },
  deleteBtn: { alignItems: 'center', paddingVertical: 8 },
  pressed: { opacity: 0.7 },
})

export default ReminderForm
