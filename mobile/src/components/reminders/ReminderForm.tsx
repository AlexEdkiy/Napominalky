import VoiceInput from '@/components/voice/VoiceInput'
import HeaderCreateButton from '@/components/common/HeaderCreateButton'
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame'
import { useEditorScroll } from '@/hooks/useEditorScroll'
import { t, useLanguage } from '@/i18n'
import React, { useEffect, useRef, useState } from 'react'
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
  onSubmit: (values: ReminderFormValues, saved: () => void, failed: () => void) => void
  onDelete?: (deleted: () => void) => void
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
  const [baseline] = useState(start)
  const editing = initialValues !== undefined
  const submitting = useRef(false)
  const deleted = useRef(false)
  const [pending, setPending] = useState(false)
  const [exit, setExit] = useState<(() => void) | null>(null)
  const busy = pending || isSaving || exit !== null
  const exportedToCalendar = start.exportedToCalendar

  const headerTitle = initialValues === undefined
    ? t("Новое напоминание")
    : (initialValues.title.trim().length > 0 ? initialValues.title : t("Напоминание"))

  const remindAtValid = remindAt.trim().length > 0 && isValidIso(remindAt)
  const canSubmit = title.trim().length > 0 && remindAtValid

  const isDirty =
    title !== baseline.title || notes !== baseline.notes ||
    remindAt !== baseline.remindAt || recurrence !== baseline.recurrence ||
    (editing && exportToCalendar !== baseline.exportToCalendar)

  const leave = (): void => onBack?.()
  // Release the navigation guard before leaving. A failed write keeps the draft intact.
  const submit = (afterSave: () => void): void => {
    if (!canSubmit || busy || submitting.current) return
    submitting.current = true
    setPending(true)
    onSubmit({
      title: title.trim(),
      notes: notes.trim(),
      remindAt,
      recurrence,
      exportToCalendar: !exportedToCalendar && exportToCalendar,
      exportedToCalendar,
    }, () => setExit(() => afterSave), () => {
      submitting.current = false
      setPending(false)
      Alert.alert(t("Не удалось сохранить напоминание"), t("Изменения остались в форме. Попробуйте ещё раз."))
    })
  }
  const requestExit = (action: () => void): void => {
    if (busy || submitting.current) return
    if (!isDirty) return action()
    if (editing && canSubmit) return submit(action)
    confirmLeave(canSubmit, () => submit(action), () => setExit(() => action))
  }
  usePreventRemove(!exit && (isDirty || pending), ({ data }) => {
    // A confirmed deletion may invalidate this screen before the form renders again.
    if (deleted.current) return navigation.dispatch(data.action)
    requestExit(() => navigation.dispatch(data.action))
  })
  useEffect(() => { exit?.() }, [exit])

  const showActions = (): void => {
    const discard = (): void => {
      setTitle(baseline.title)
      setNotes(baseline.notes)
      setRemindAt(baseline.remindAt)
      setRecurrence(baseline.recurrence)
      setExportToCalendar(baseline.exportToCalendar)
    }
    Alert.alert(t("Напоминание"), undefined, [
      ...(isDirty ? [{ text: t("Отменить изменения"), onPress: discard }] : []),
      { text: t("Удалить"), style: 'destructive', onPress: () => onDelete?.(() => {
        deleted.current = true
        leave()
      }) },
      { text: t("Отмена"), style: 'cancel' },
    ], { cancelable: true })
  }
  const showFooter = !keyboardOpen && (!editing || (!!footer && !isDirty))

  return (
    <View {...frameProps} pointerEvents={busy ? 'none' : 'auto'} style={[styles.root, {
      backgroundColor: colors.screenBg, paddingBottom: overlap + (keyboardOpen ? 8 : insets.bottom),
    }]}>
      <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
        <Pressable
          onPress={() => requestExit(leave)}
          accessibilityRole="button"
          accessibilityLabel={t("Назад")}
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </Pressable>
        <View style={styles.flex}>
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72}
            style={[styles.headerTitle, { color: colors.textPrimary }]}>
            {!editing && keyboardOpen ? t("Напоминание") : headerTitle}
          </Text>
          {editing && isDirty && (
            <Text style={{ color: colors.textSecondary, fontSize: 12 }}>
              {canSubmit ? t("Сохранится при выходе") : t("Заполните заголовок и дату, чтобы сохранить.")}
            </Text>
          )}
        </View>
        {editing && onDelete && (
          <Pressable onPress={showActions} accessibilityRole="button"
            accessibilityLabel={t("Другие действия")} style={styles.moreBtn}>
            <Ionicons name="ellipsis-horizontal" size={24} color={colors.textPrimary} />
          </Pressable>
        )}
        {!editing && keyboardOpen && (
          <HeaderCreateButton label={submitLabel} onPress={() => submit(leave)} disabled={busy || !canSubmit} />
        )}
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
        </ScrollView>

        {showFooter && (
          <View style={styles.bottomBar}>
            {editing ? footer : (
              <Pressable
                onPress={() => submit(leave)}
                accessibilityRole="button"
                accessibilityLabel={submitLabel}
                disabled={busy || !canSubmit}
                style={({ pressed }) => [
                  styles.createBtn,
                  { backgroundColor: canSubmit && !busy ? colors.accent : colors.textFaint },
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name="checkmark-circle" size={22} color="#FFFFFF" />
                <Text style={[typography.buttonLabel, styles.createBtnLabel]}>{submitLabel}</Text>
              </Pressable>
            )}
          </View>
        )}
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
  const cursor = useRef<{ start: number; end: number } | undefined>(undefined)
  const notesRef = React.useRef<TextInput>(null)
  return (
    <View style={styles.section}>
      <SectionHeading dotColor={colors.accent} title={t("О чём напомнить")} colors={colors} testID="dot-about" />
      <View
        testID="about-card"
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
      >
        <View style={styles.fieldBlock}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <FieldLabel text={t("ЗАГОЛОВОК")} color={colors.textTertiary} />
            <VoiceInput label={t("Заголовок напоминания")} value={title} onChange={onTitleChange} />
          </View>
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
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <FieldLabel text={t("ЗАМЕТКА")} color={colors.textTertiary} />
            <VoiceInput label={t("Заметка к напоминанию")} value={notes} onChange={onNotesChange} multiline selection={cursor} />
          </View>
          <TextInput
            ref={notesRef}
            {...editor.body}
            value={notes}
            onChangeText={onNotesChange}
            onSelectionChange={e => { cursor.current = e.nativeEvent.selection }}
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
  bottomBar: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 12 },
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
  moreBtn: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44 },
  pressed: { opacity: 0.7 },
})

export default ReminderForm
