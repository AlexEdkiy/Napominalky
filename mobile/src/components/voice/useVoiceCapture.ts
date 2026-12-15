import { useEffect, useRef, useState } from 'react'
import { AppState, Linking, PermissionsAndroid } from 'react-native'
import { t, type Language } from '@/i18n'
import type { LocalSpeech, VoiceEvent } from '@/services/localSpeech'

type Phase = VoiceEvent['state'] | 'install' | 'starting' | 'permission' | 'empty' | 'busy'
let sequence = 0

export function useVoiceCapture(engine: LocalSpeech, language: Language, close: () => void,
  mode: 'field' | 'batch' | 'command' | 'confirmation') {
  const batch = mode === 'batch'
  const autoStopped = useRef(false)
  const stopping = useRef(false)
  const [phase, setPhase] = useState<Phase>(() => engine.installed(language) ? 'ready' : 'install')
  const [seconds, setSeconds] = useState(0)
  const [percent, setPercent] = useState(0)
  const [draft, setDraft] = useState('')
  const active = useRef<string | null>(null)
  const closed = useRef(false)
  const recording = phase === 'listening'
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
    autoStopped.current = false
    stopping.current = false
    setDraft('')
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
      if (!engine.start(id, language, download)) {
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
    if (engine.installed(language)) void begin(false)
    return () => {
      closed.current = true
      events.remove()
      background.remove()
      if (active.current) engine.cancel(active.current)
      active.current = null
    }
  }, [engine, language])

  // The field mic remains manual. Only command mode advances after a pause.
  useEffect(() => {
    if (!recording || !draft.trim() || (mode !== 'command' && mode !== 'confirmation')) return
    const id = active.current
    const timeout = setTimeout(() => {
      if (id && active.current === id && !stopping.current) {
        stopping.current = true
        autoStopped.current = true
        engine.stop(id)
      }
    }, mode === 'command' ? 3500 : 1400)
    return () => clearTimeout(timeout)
  }, [recording, mode, draft, engine])

  const ready = phase === 'ready'
  const download = phase === 'install' || phase === 'downloading' || phase === 'storage' ||
    ((phase === 'busy' || phase === 'failed') && !engine.installed(language))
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
    return ''
  }
  const action =
    recording ? t('Стоп') : phase === 'permission' ? t('Настройки') :
    download ? t('Скачать') : t('Говорить')
  const stop = () => {
    autoStopped.current = false
    const id = active.current
    if (!id) return
    if (phase === 'starting') {
      active.current = null
      engine.cancel(id)
      setPhase('ready')
    } else if (recording && !stopping.current) {
      stopping.current = true
      engine.stop(id)
    }
  }
  const press = () => {
    if (recording) return stop()
    if (phase === 'permission') return void Linking.openSettings().catch(() => setPhase('failed'))
    void begin(download)
  }
  return { phase, seconds, draft, setDraft, dismiss, recording, download, waiting,
    action, press, stop, hint: help(), autoStopped: autoStopped.current }
}
