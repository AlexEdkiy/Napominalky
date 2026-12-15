import VoiceNoteHelp from '@/components/voice/VoiceNoteHelp'
import VoiceInput from '@/components/voice/VoiceInput'
import HeaderCreateButton from '@/components/common/HeaderCreateButton'
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame'
import { useEditorScroll } from '@/hooks/useEditorScroll'
import { t, useLanguage } from '@/i18n'
import React, { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ShareTextButton from '@/components/common/ShareTextButton'
import { noteShareText } from '@/utils/shareText'
import SectionLabel from '@/components/ui/SectionLabel'
import NoteColorPicker from '@/components/notes/NoteColorPicker'
import type { NoteColor } from '@/db/repositories/notesRepo'
import { useDebouncedCallback } from '@/hooks/useDebouncedCallback'
import { useTheme } from '@/theme'

export interface NoteFormValues {
  title: string
  body: string
  color?: NoteColor | null
}

interface NoteFormProps {
  mode: 'new' | 'existing'
  initialValues?: Partial<NoteFormValues>
  isPinned?: boolean
  isArchived?: boolean
  /**
   * Вызывается при автосохранении. В existing + autoSaveText=false вызывается
   * ТОЛЬКО при изменении цвета (или явном сохранении). В new — всегда.
   */
  onAutoSave: (values: NoteFormValues) => void
  /**
   * Отдельный колбэк только на изменение цвета (немедленно, без debounce).
   * Если не передан — используется onAutoSave.
   */
  onColorChange?: (color: NoteColor | null) => void
  /**
   * Уведомляет родителя о текущих title/body при каждом изменении.
   * Нужно для parent-side сохранения по «Да» в Alert.
   */
  onTextChange?: (title: string, body: string) => void
  onTogglePin?: () => void
  onToggleArchive?: () => void
  onDelete?: () => void
  onSave?: () => void
  onBack?: () => void
  /** Вызывается при каждом изменении текста; передаёт isDirty (title/body) */
  onDirtyChange?: (isDirty: boolean) => void
  /**
   * Управляет автосохранением title/body через debounce.
   * true (default) — сохраняет текст по debounce (режим «новая заметка»).
   * false — текст НЕ сохраняется по debounce; только цвет сохраняется немедленно.
   */
  autoSaveText?: boolean
}

const AUTOSAVE_DELAY = 800

const NoteForm: React.FC<NoteFormProps> = ({
  mode,
  initialValues,
  isPinned = false,
  onAutoSave,
  onColorChange,
  onTextChange,
  onTogglePin,
  onDelete,
  onSave,
  onBack,
  onDirtyChange,
  autoSaveText = true,
}) => {
  useLanguage()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { frameProps, overlap, keyboardOpen } = useKeyboardFrame()
  const editor = useEditorScroll()
  const cursor = useRef<{ start: number; end: number } | undefined>(undefined)
  const bodyRef = useRef<TextInput>(null)
  const [title, setTitle] = useState(initialValues?.title ?? '')
  const [body, setBody] = useState(initialValues?.body ?? '')
  const [color, setColor] = useState<NoteColor | null>(initialValues?.color ?? null)

  const initialTitle = useRef(initialValues?.title ?? '')
  const initialBody = useRef(initialValues?.body ?? '')
  const isTextDirtyRef = useRef(false)

  const debouncedSave = useDebouncedCallback(onAutoSave, AUTOSAVE_DELAY)

  useEffect(() => {
    if (!autoSaveText) return
    if (isTextDirtyRef.current) debouncedSave({ title, body, color })
  }, [title, body, autoSaveText, debouncedSave, color])

  const checkTextDirty = (nextTitle: string, nextBody: string): boolean =>
    nextTitle !== initialTitle.current || nextBody !== initialBody.current

  const handleTitle = (text: string): void => {
    setTitle(text)
    onTextChange?.(text, body)
    const dirty = checkTextDirty(text, body)
    isTextDirtyRef.current = dirty
    onDirtyChange?.(dirty)
  }

  const handleBody = (text: string): void => {
    setBody(text)
    onTextChange?.(title, text)
    const dirty = checkTextDirty(title, text)
    isTextDirtyRef.current = dirty
    onDirtyChange?.(dirty)
  }

  const handleColor = (next: NoteColor | null): void => {
    setColor(next)
    // Цвет сохраняется немедленно, не считается «грязным» текстом
    if (onColorChange !== undefined) {
      onColorChange(next)
    } else {
      onAutoSave({ title, body, color: next })
    }
  }

  const handleSave = (): void => {
    if (title.trim().length === 0 && body.trim().length === 0) return
    onAutoSave({ title, body, color })
    onSave?.()
  }

  return (
    <View {...frameProps} style={[styles.root, {
      paddingTop: insets.top + 12,
      paddingBottom: overlap + (keyboardOpen ? 8 : insets.bottom + 12),
    }]}>
      {/* App bar */}
      <View style={styles.appBar}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t("Назад")}
          style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </Pressable>

        <View style={styles.appBarTitle}>
          <SectionLabel
            text={mode === 'new' ? t("Новая заметка") : t("Заметка")}
            color={colors.textPrimary}
          />
        </View>

        {mode === 'new' && keyboardOpen ? (
          <HeaderCreateButton label={t("Создать заметку")} onPress={handleSave}
            disabled={!title.trim() && !body.trim()} />
        ) : (
          <>
            <Pressable
              onPress={onTogglePin}
              accessibilityRole="button"
              accessibilityLabel={isPinned ? t("Открепить") : t("Закрепить")}
              style={[
                styles.iconBtn,
                { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                isPinned && { backgroundColor: colors.accentSoftBg },
              ]}
            >
              <Ionicons name="pin" size={20} color={isPinned ? colors.accent : colors.textSecondary} />
            </Pressable>

            <ShareTextButton text={noteShareText(title, body)} />

            {mode === 'new' ? (
              <Pressable
                onPress={handleSave}
                accessibilityRole="button"
                accessibilityLabel={t("Сохранить")}
                style={[styles.iconBtn, styles.saveBtnIcon, { backgroundColor: colors.accent }]}
              >
                <Ionicons name="checkmark" size={20} color="#FFFFFF" />
              </Pressable>
            ) : null}
          </>
        )}
        {mode === 'existing' && onDelete && (
          <Pressable onPress={onDelete} accessibilityRole="button" accessibilityLabel={t("Удалить заметку")}
            style={[styles.iconBtn, { borderColor: colors.borderSubtle }]}>
            <Ionicons name="trash-outline" size={20} color={colors.danger} />
          </Pressable>
        )}
      </View>

      <ScrollView testID="note-scroll" {...editor.scroll} style={styles.scroll} keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}>
        {/* Заголовок */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <SectionLabel text={t("Заголовок")} />
          <View style={{ flexDirection: 'row' }}>
            <VoiceNoteHelp />
            <VoiceInput label={t("Заголовок заметки")} value={title} onChange={handleTitle} />
          </View>
        </View>
        <TextInput
          {...editor.title}
          onSubmitEditing={() => bodyRef.current?.focus()}
          value={title}
          onChangeText={handleTitle}
          placeholder={t("Заголовок")}
          placeholderTextColor={colors.textTertiary}
          style={[
            styles.titleInput,
            { backgroundColor: colors.surface, borderColor: colors.borderInput, color: colors.textPrimary },
          ]}
          returnKeyType="next"
          accessibilityLabel={t("Заголовок заметки")}
        />

        {/* Текст */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <SectionLabel text={t("Текст")} />
          <VoiceInput label={t("Текст заметки")} value={body} onChange={handleBody} multiline selection={cursor} />
        </View>
        <TextInput
          ref={bodyRef}
          {...editor.body}
          onLayout={editor.onBodyLayout}
          value={body}
          onChangeText={handleBody}
          onSelectionChange={e => { cursor.current = e.nativeEvent.selection }}
          placeholder={t("Начните писать…")}
          placeholderTextColor={colors.textTertiary}
          multiline
          style={[
            styles.bodyInput,
            { maxHeight: editor.maxHeight, minHeight: Math.min(120, editor.maxHeight ?? 120) },
            { backgroundColor: colors.surface, borderColor: colors.borderInput, color: colors.textPrimary },
          ]}
          textAlignVertical="top"
          accessibilityLabel={t("Текст заметки")}
        />

        {/* Цвет метки */}
        <SectionLabel text={t("Цвет метки")} />
        <NoteColorPicker value={color} onChange={handleColor} />
      </ScrollView>

      {/* Кнопка Создать — только для новой заметки */}
      {mode === 'new' && !keyboardOpen ? (
        <Pressable
          onPress={handleSave}
          accessibilityRole="button"
          accessibilityLabel={t("Создать заметку")}
          style={({ pressed }) => [
            styles.createBtn,
            { backgroundColor: colors.accent },
            pressed && styles.createBtnPressed,
          ]}
        >
          <Ionicons name="checkmark-circle" size={22} color="#FFFFFF" />
          <SectionLabel text={t("Создать")} color="#FFFFFF" />
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 16,
  },
  scroll: { flex: 1 },
  content: { gap: 10, paddingVertical: 8 },
  appBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  appBarTitle: {
    flex: 1,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnIcon: {
    borderWidth: 0,
    shadowColor: '#0D9488',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  titleInput: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 15,
    fontSize: 18,
    fontWeight: '700',
  },
  bodyInput: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    fontSize: 15,
  },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 56,
    borderRadius: 18,
    marginTop: 6,
    shadowColor: '#0D9488',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  createBtnPressed: {
    opacity: 0.85,
  },
})

export default NoteForm
