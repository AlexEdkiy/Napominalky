import React, { useEffect, useRef, useState } from 'react'
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'

import { QueryKeys } from '@/constants/QueryKeys'
import { activeDatabaseScope } from '@/db/databaseScope'
import { notesRepo } from '@/db/repositories/notesRepo'
import { useEditorScroll } from '@/hooks/useEditorScroll'
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame'
import { getLanguage, t, useLanguage, type Language } from '@/i18n'
import type { LocalSpeech } from '@/services/localSpeech'
import { useTheme } from '@/theme'
import { canSaveVoiceNote, noteDecision, parseVoiceNote, type VoiceNoteDraft } from '@/utils/voiceNote'
import VoiceNoteHelp, { voiceNoteExample } from './VoiceNoteHelp'
import { useVoiceCapture } from './useVoiceCapture'

interface Props {
  engine: LocalSpeech
  close: () => void
  saved: () => void
}

interface ConfirmationProps {
  engine: LocalSpeech
  language: Language
  finish: (decision: ReturnType<typeof noteDecision>) => void
}

// A second session keeps even a final “save” inside the body literal.
// Stop listening when the user starts editing or the confirmation times out.
function Confirmation({ engine, language, finish }: ConfirmationProps) {
  const { colors } = useTheme()
  const capture = useVoiceCapture(engine, language, () => finish(null), 'confirmation')
  const { phase, draft } = capture
  useEffect(() => {
    const timeout = setTimeout(() => finish(null), 10000)
    return () => clearTimeout(timeout)
  }, [])
  useEffect(() => {
    if (phase === 'review') finish(noteDecision(draft, language))
    else if (!['starting', 'listening', 'ready'].includes(phase)) finish(null)
  }, [phase, draft, language])
  return (
    <Pressable onPress={() => finish(null)} accessibilityRole="button"
      accessibilityLabel={t('Выключить микрофон')} style={[styles.banner, { backgroundColor: colors.accentSoftBg }]}>
      <Ionicons name="mic" size={22} color={colors.accent} />
      <Text style={{ flex: 1, color: colors.textPrimary }} accessibilityLiveRegion="polite">
        {capture.recording ? t('Скажите «Сохранить» или «Отмена»') : t('Подготовка микрофона…')}
      </Text>
      <Ionicons name="close" size={20} color={colors.accent} />
    </Pressable>
  )
}

function useVoiceNote({ engine, close, saved }: Props) {
  const language = useLanguage()
  const [initial] = useState(() => ({ language, scope: activeDatabaseScope() }))
  const query = useQueryClient()
  const capture = useVoiceCapture(engine, initial.language, close, 'command')
  const [note, setNote] = useState<VoiceNoteDraft | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const mounted = useRef(true)
  const review = capture.phase === 'review'
  const valid = !!note && canSaveVoiceNote(note)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const cancel = () => {
    if (locked.current) return
    locked.current = true
    capture.dismiss()
  }
  const inScope = () => initial.scope === activeDatabaseScope() && initial.language === getLanguage()
  useEffect(() => {
    if (!inScope()) cancel()
  }, [language, capture.phase])

  // Only process a final result. Edits to a malformed phrase are parsed on demand.
  const interpret = (automatic: boolean) => {
    const parsed = parseVoiceNote(capture.draft, initial.language)
    if (!parsed) return
    Keyboard.dismiss()
    setNote(parsed)
    setConfirming(automatic && canSaveVoiceNote(parsed))
  }
  useEffect(() => {
    if (review) interpret(capture.autoStopped)
  }, [review])

  const save = async () => {
    if (locked.current || !mounted.current || !note || !valid) return
    if (!inScope()) return cancel()
    locked.current = true
    setSaving(true)
    setConfirming(false)
    Keyboard.dismiss()
    try {
      // Bind the current local repository synchronously, including in airplane mode.
      await notesRepo.createNote({ title: note.title.trim(), body: note.body.trim(), color: null })
    } catch {
      locked.current = false
      setSaving(false)
      setError(t('Не удалось сохранить заметку. Попробуйте ещё раз.'))
      return
    }
    void query.invalidateQueries({ queryKey: QueryKeys.notes.all })
    if (mounted.current && inScope()) saved()
  }

  const edit = (patch: Partial<VoiceNoteDraft>) => {
    setConfirming(false)
    setError('')
    if (note) setNote({ ...note, ...patch })
  }
  const retry = () => {
    Keyboard.dismiss()
    setError('')
    setNote(null)
    setConfirming(false)
    capture.press()
  }
  return { language, capture, review, note, valid, saving, confirming, setConfirming, error,
    cancel, save, retry, edit, interpret }
}

export default function VoiceNote(props: Props) {
  const { language, capture, review, note, valid, saving, confirming, setConfirming, error,
    cancel, save, retry, edit, interpret } = useVoiceNote(props)
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { frameProps, overlap } = useKeyboardFrame()
  const editor = useEditorScroll()
  const text = { color: colors.textPrimary }
  const input = [styles.input, text, { backgroundColor: colors.surface, borderColor: colors.borderInput }]
  const bodyStyle = [input, styles.body, editor.maxHeight ? {
    minHeight: Math.min(128, editor.maxHeight), maxHeight: Math.min(280, editor.maxHeight),
  } : null]
  const button = note ? t('Сохранить') : review ? t('Разобрать') : capture.action
  const disabled = note ? !valid || saving : review && !parseVoiceNote(capture.draft, language)
  const hint = note ? (!note.title.trim() || !note.body.trim() ? t('Заполните заголовок и текст.') :
    !valid ? t('В названии может быть до 255 символов.') : t('Проверьте заметку перед сохранением.')) :
    review ? t('Нужны слова «новая заметка», «заголовок» и «текст». Исправьте фразу или повторите.') :
    capture.hint || t('Говорите одной фразой. После паузы можно подтвердить голосом.')

  return (
    <Modal visible animationType="fade" onRequestClose={cancel} statusBarTranslucent>
      <View {...frameProps} style={[styles.page, { backgroundColor: colors.screenBg,
        paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, overlap) + 10 }]}>
        <View style={styles.bar}>
          <Pressable accessibilityRole="button" onPress={cancel} disabled={saving} style={styles.control}>
            <Text style={{ color: colors.accent }}>{t('Отмена')}</Text>
          </Pressable>
          {capture.recording && <View style={styles.timer}>
            <Ionicons name="mic" size={20} color={colors.danger} />
            <Text style={text}>{capture.seconds} / 60</Text>
          </View>}
          {!capture.waiting && <Pressable accessibilityRole="button" disabled={disabled}
            onPress={note ? save : review ? () => interpret(false) : capture.press}
            style={[styles.control, { backgroundColor: capture.recording ? colors.danger : colors.accent,
              opacity: disabled ? 0.45 : 1 }]}>
            <Text style={styles.action}>{button}</Text>
          </Pressable>}
        </View>
        <ScrollView {...editor.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}
          onContentSizeChange={() => { if (capture.recording) editor.scroll.ref.current?.scrollToEnd({ animated: false }) }}>
          <View style={styles.bar}>
            <Text style={[styles.heading, text]}>{note ? t('Новая заметка') : t('Создать голосом')}</Text>
            <VoiceNoteHelp beforeOpen={() => {
              setConfirming(false)
              capture.stop()
            }} />
          </View>
          <Text style={{ color: error ? colors.danger : colors.textSecondary }} accessibilityLiveRegion="polite">
            {error || hint}
          </Text>
          {note ? <>
            {confirming && <Confirmation engine={props.engine} language={language} finish={decision => {
              setConfirming(false)
              if (decision === 'save') void save()
              if (decision === 'cancel') cancel()
            }} />}
            <Text style={text}>{t('Заголовок')}</Text>
            <TextInput accessibilityLabel={t('Заголовок заметки')} style={[input, styles.title]} value={note.title}
              editable={!saving} {...editor.title} onFocus={() => { setConfirming(false); editor.title.onFocus() }}
              onChangeText={title => edit({ title })} />
            <Text style={text}>{t('Текст')}</Text>
            <TextInput accessibilityLabel={t('Текст заметки')} style={bodyStyle} {...editor.body} onLayout={editor.onBodyLayout} value={note.body}
              multiline textAlignVertical="top" editable={!saving} onFocus={() => { setConfirming(false); editor.body.onFocus() }}
              onChangeText={body => edit({ body })} />
            {!confirming && valid && <Pressable accessibilityRole="button" style={styles.control} disabled={saving}
              onPress={() => { Keyboard.dismiss(); setConfirming(true) }}>
              <Text style={{ color: colors.accent }}>{t('Подтвердить голосом')}</Text>
            </Pressable>}
          </> : <>
            <View style={[styles.example, { backgroundColor: colors.accentSoftBg }]}>
              <Text style={[styles.phrase, { color: colors.textPrimary }]}>
                {voiceNoteExample()}
              </Text>
            </View>
            {capture.download && <Text style={text}>
              {language === 'ru' ? t('Русский · 46 МБ') : t('Английский · 41 МБ')}
            </Text>}
            {review ? <TextInput value={capture.draft} onChangeText={capture.setDraft} multiline
              accessibilityLabel={t('Результат диктовки')} textAlignVertical="top" style={bodyStyle} {...editor.body} onLayout={editor.onBodyLayout} /> :
              <Text style={[styles.phrase, text]}>{capture.draft}</Text>}
          </>}
          {review && !confirming && <Pressable accessibilityRole="button" disabled={saving}
            onPress={retry} style={styles.control}>
            <Text style={{ color: colors.accent }}>{t('Продиктовать заново')}</Text>
          </Pressable>}
        </ScrollView>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 18 },
  content: { gap: 12, paddingVertical: 16 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  control: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, paddingHorizontal: 14 },
  action: { color: '#fff', fontSize: 16, fontWeight: '700' },
  timer: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  heading: { flex: 1, fontWeight: '700', fontSize: 24 },
  example: { padding: 16, borderRadius: 18 },
  banner: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderRadius: 16 },
  phrase: { fontSize: 19, lineHeight: 28 },
  input: { padding: 14, borderRadius: 16, borderWidth: 1, fontSize: 18 },
  title: { fontWeight: '600' },
  body: { minHeight: 128, maxHeight: 280, lineHeight: 25 },
})
