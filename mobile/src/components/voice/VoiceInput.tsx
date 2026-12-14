import React, { useEffect, useRef, useState } from 'react'
import { AppState, Keyboard, Linking, Modal, PermissionsAndroid, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { activeDatabaseScope } from '@/db/databaseScope'
import { useKeyboardFrame } from '@/hooks/useKeyboardFrame'
import { t, useLanguage } from '@/i18n'
import { localSpeech, type LocalSpeech, type VoiceEvent } from '@/services/localSpeech'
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

type Phase = VoiceEvent['state'] | 'install' | 'starting' | 'permission' | 'empty' | 'busy'
let sequence = 0

export default function VoiceInput(props: Props) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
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
  const [phase, setPhase] = useState<Phase>(() => engine.installed(language) ? 'ready' : 'install')
  const transcript = useRef<ScrollView>(null)
  const [seconds, setSeconds] = useState(0)
  const [percent, setPercent] = useState(0)
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState('')
  const active = useRef<string | null>(null)
  const closed = useRef(false)
  const batch = !!onAddNames
  const lines = reviewLines(draft)
  const next = insertSpeech(initial.value, multiline ? draft : lines.join(' '), initial.selection)
  const review = phase === 'review'
  const recording = phase === 'listening'
  const valid = lines.length > 0 && (batch ? validNames(lines) : multiline || validNames([next]))

  useEffect(() => {
    if (!recording) return
    const started = Date.now()
    const timer = setInterval(() => setSeconds(Math.min(60, Math.floor((Date.now() - started) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [recording])

  const dismiss = () => {
    closed.current = true
    if (active.current) engine.cancel(active.current)
    active.current = null
    close()
  }
  const begin = async (download: boolean) => {
    if (active.current || closed.current) return
    const id = String(++sequence)
    active.current = id
    setProblem('')
    setPercent(0)
    setSeconds(0)
    setPhase(download ? 'downloading' : 'starting')
    try {
      if (!download) {
        const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO
        const allowed = await PermissionsAndroid.check(permission) ||
          await PermissionsAndroid.request(permission) === PermissionsAndroid.RESULTS.GRANTED
        if (closed.current || active.current !== id) return
        if (!allowed) {
          active.current = null
          setPhase('permission')
          return
        }
      }
      if (!engine.start(id, initial.language, download)) {
        active.current = null
        setPhase('busy')
      }
    } catch {
      active.current = null
      if (!closed.current) setPhase('failed')
    }
  }

  useEffect(() => {
    closed.current = false
    const events = engine.addListener('onVoice', event => {
      if (event.id !== active.current || closed.current) return
      if (event.state === 'downloading') return setPercent(event.percent)
      if (event.state !== 'listening') active.current = null
      if (event.state === 'review' || event.state === 'listening') {
        const result = event.text.filter(Boolean).join(batch ? '\n' : ' ')
        setDraft(result)
        if (!result && event.state === 'review') return setPhase('empty')
      }
      setPhase(event.state)
    })
    const background = AppState.addEventListener('change', state => {
      if (state === 'background') dismiss()
    })
    if (engine.installed(initial.language)) void begin(false)
    return () => {
      closed.current = true
      events.remove()
      background.remove()
      if (active.current) engine.cancel(active.current)
      active.current = null
    }
  }, [engine, initial])

  const apply = () => {
    if (!valid || closed.current) return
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
      dismiss()
    } catch {
      setProblem(t('Не удалось добавить пункты. Проверьте список и повторите.'))
    }
  }

  const ready = phase === 'ready'
  const download = phase === 'install' || phase === 'downloading' || phase === 'storage' ||
    ((phase === 'busy' || phase === 'failed') && !engine.installed(initial.language))
  const waiting = phase === 'starting' || phase === 'downloading'
  const help = () => {
    if (phase === 'permission') return t('Разрешите доступ к микрофону в настройках приложения.')
    if (phase === 'storage') return t('Недостаточно места для распаковки модели. Освободите 160 МБ.')
    if (phase === 'failed') return download ? t('Не удалось загрузить модель. Проверьте соединение.') :
      t('Не удалось начать запись. Проверьте микрофон и повторите.')
    if (phase === 'busy') return t('Предыдущая операция завершается. Повторите через несколько секунд.')
    if (phase === 'empty') return t('Речь не распознана. Попробуйте ещё раз.')
    if (phase === 'downloading') return percent === 100 ? t('Проверяем модель…') : t('Загрузка модели — {0}%', [percent])
    if (download) return t('Загрузите модель Vosk один раз. После этого диктовка работает без интернета. Звук остаётся на телефоне.')
    if (ready) return t('Модель готова. Нажмите «Говорить», когда будете готовы.')
    if (phase === 'starting') return t('Подготовка микрофона…')
    if (recording) return batch ? t('Говорите, делая паузы между пунктами. До 60 секунд.') : t('Говорите. До 60 секунд.')
    if (!lines.length) return t('Введите текст.')
    if (batch && lines.length > DICTATION_LIMIT) return t('За раз можно добавить до {0} пунктов.', [DICTATION_LIMIT])
    if (!valid) return t('В названии может быть до 255 символов.')
    return batch ? t('Каждая строка — отдельный пункт. Исправьте текст перед добавлением.') :
      t('Проверьте текст перед вставкой.')
  }
  const action = review ? (batch ? t('Добавить ({0})', [lines.length]) : t('Вставить')) :
    recording ? t('Стоп') : phase === 'permission' ? t('Настройки') :
    download ? t('Скачать') : t('Говорить')
  const press = () => {
    if (review) return apply()
    if (recording && active.current) return engine.stop(active.current)
    if (phase === 'permission') return void Linking.openSettings().catch(() => setPhase('failed'))
    void begin(download)
  }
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
