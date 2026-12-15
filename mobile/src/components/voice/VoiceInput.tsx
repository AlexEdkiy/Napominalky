import React, { useRef, useState } from 'react'
import { Keyboard, Modal, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { activeDatabaseScope } from '@/db/databaseScope'
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame'
import { t, useLanguage } from '@/i18n'
import { useVoiceMode } from '@/hooks/useVoiceMode'
import type { LocalSpeech } from '@/services/localSpeech'
import { useVoiceCapture } from './useVoiceCapture'
import { useTheme } from '@/theme'
import { DICTATION_LIMIT, insertSpeech, reviewLines, validNames, type Selection } from '@/utils/dictation'

interface Props {
  label: string
  value: string
  onChange: (value: string) => void
  multiline?: boolean
  selection?: React.RefObject<Selection | undefined>
  onAddNames?: ((names: string[]) => void) | undefined
}

export default function VoiceInput(props: Props) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const localSpeech = useVoiceMode()
  React.useEffect(() => { if (!localSpeech) setOpen(false) }, [localSpeech])
  if (!localSpeech) return null
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={t('Продиктовать — {0}', [props.label])}
        onPress={() => { Keyboard.dismiss(); setOpen(true) }}
        style={({ pressed }) => [styles.mic, { backgroundColor: pressed ? colors.accentSoftBg : 'transparent' }]}>
        <Ionicons name="mic-outline" size={22} color={colors.accent} />
      </Pressable>
      {open && <VoicePanel {...props} engine={localSpeech} close={() => setOpen(false)} />}
    </>
  )
}

function VoicePanel({ engine, close, label, value, onChange, selection, multiline, onAddNames }:
  Props & { engine: LocalSpeech; close: () => void }) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { frameProps, overlap } = useKeyboardFrame()
  const language = useLanguage()
  const [initial] = useState(() => ({
    value, selection: selection?.current, scope: activeDatabaseScope(), language,
  }))
  const transcript = useRef<ScrollView>(null)
  const [problem, setProblem] = useState('')
  const batch = !!onAddNames
  const capture = useVoiceCapture(engine, initial.language, close, batch ? 'batch' : 'field')
  const { phase, seconds, draft, setDraft, dismiss, recording, download, waiting } = capture
  const lines = reviewLines(draft)
  const next = insertSpeech(initial.value, multiline ? draft : lines.join(' '), initial.selection)
  const review = phase === 'review'
  const valid = lines.length > 0 && (batch ? validNames(lines) : multiline || validNames([next]))

  const applied = useRef(false)
  const apply = () => {
    if (!valid || applied.current) return
    if (initial.scope !== activeDatabaseScope() || initial.language !== language) return dismiss()
    if (value !== initial.value) {
      setProblem(t('Поле изменилось. Скопируйте текст и откройте диктовку заново.'))
      return
    }
    try {
      if (onAddNames) onAddNames(lines)
      else {
        onChange(next)
        if (selection) {
          const caret = next.length - (initial.value.length - (initial.selection?.end ?? initial.value.length))
          selection.current = { start: caret, end: caret }
        }
      }
      applied.current = true
      dismiss()
    } catch {
      setProblem(t('Не удалось добавить пункты. Проверьте список и повторите.'))
    }
  }

  const help = () => {
    if (capture.hint) return capture.hint
    if (recording) return batch ? t('Говорите, делая паузы между пунктами. До 60 секунд.') : t('Говорите. До 60 секунд.')
    if (!lines.length) return t('Введите текст.')
    if (batch && lines.length > DICTATION_LIMIT) return t('За раз можно добавить до {0} пунктов.', [DICTATION_LIMIT])
    if (!valid) return t('В названии может быть до 255 символов.')
    return batch ? t('Каждая строка — отдельный пункт. Исправьте текст перед добавлением.') :
      t('Проверьте текст перед вставкой.')
  }
  const action = review ? (batch ? t('Добавить ({0})', [lines.length]) : t('Вставить')) :
    capture.action
  const press = review ? apply : capture.press
  return (
    <Modal visible animationType="fade" onRequestClose={dismiss} statusBarTranslucent>
      <View {...frameProps} style={[styles.page, { backgroundColor: colors.screenBg, paddingTop: insets.top + 10,
        paddingBottom: Math.max(insets.bottom, overlap) + 10 }]}>
        <View style={styles.bar}>
          <Pressable accessibilityRole="button" onPress={dismiss} style={styles.button}>
            <Text style={{ color: colors.accent }}>{t('Отмена')}</Text>
          </Pressable>
          {recording && <View style={styles.timer}>
            <Ionicons name="mic" size={18} color={colors.danger} />
            <Text style={{ color: colors.textPrimary }}>
              {seconds === 60 ? '1:00' : '0:' + String(seconds).padStart(2, '0')}
            </Text>
          </View>}
          {!waiting && <Pressable accessibilityRole="button" disabled={review && !valid}
            style={[styles.button, { backgroundColor: recording ? colors.danger : colors.accent,
              opacity: review && !valid ? 0.45 : 1 }]} onPress={press}>
            <Text style={styles.action}>{action}</Text>
          </Pressable>}
        </View>
        <Text numberOfLines={1} style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
        <Text accessibilityLiveRegion="polite" style={{ color: problem ? colors.danger : colors.textSecondary }}>
          {problem || help()}
        </Text>
        {download && <Text style={{ color: colors.textPrimary }}>
          {language === 'ru' ? t('Русский · 46 МБ') : t('Английский · 41 МБ')}
        </Text>}
        {review ? <TextInput value={draft} onChangeText={text => { setProblem(''); setDraft(text) }}
          multiline textAlignVertical="top" accessibilityLabel={t('Результат диктовки')}
          style={[styles.editor, { color: colors.textPrimary, backgroundColor: colors.surface }]} />
          : <ScrollView ref={transcript} onContentSizeChange={() => transcript.current?.scrollToEnd({ animated: false })}>
              <Text style={[styles.transcript, { color: colors.textPrimary }]}>{draft}</Text>
            </ScrollView>}
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  mic: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  page: { flex: 1, paddingHorizontal: 18, gap: 12 },
  timer: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontWeight: '700', fontSize: 20 },
  button: { minHeight: 44, justifyContent: 'center', borderRadius: 14, paddingHorizontal: 14 },
  action: { color: '#fff', fontSize: 16, fontWeight: '700' },
  editor: { flex: 1, padding: 14, fontSize: 18, borderRadius: 14 },
  transcript: { fontSize: 20, lineHeight: 30 },
})
