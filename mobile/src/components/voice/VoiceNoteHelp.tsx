import React from 'react'
import { Alert, Pressable } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { t } from '@/i18n'
import { useTheme } from '@/theme'
import { useVoiceMode } from '@/hooks/useVoiceMode'

export const voiceNoteExample = () => t('«Новая заметка, заголовок — Поездка, текст — купить билеты»')

export default function VoiceNoteHelp({ beforeOpen }: { beforeOpen?: () => void }) {
  const { colors } = useTheme()
  if (!useVoiceMode()) return null
  const label = t('Как продиктовать заметку')
  const show = () => {
    beforeOpen?.()
    Alert.alert(label, [
      t('На главной нажмите «+» → «Создать голосом».'),
      t('Скажите одной фразой: «Новая заметка, заголовок …, текст …». Знаки препинания произносить не нужно.'),
      voiceNoteExample(),
      t('Заголовок: Поездка\nТекст: купить билеты'),
      t('Сделайте паузу. Когда появится запрос, скажите «Сохранить» или «Отмена». Можно исправить поля и нажать «Сохранить».'),
      t('Микрофон рядом с полем заполняет только это поле. Начните сразу с его содержимого.'),
    ].join('\n\n'), [{ text: t('Понятно') }], { cancelable: true })
  }
  return (
    <Pressable onPress={show} accessibilityRole="button" accessibilityLabel={label}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="information-circle-outline" size={24} color={colors.accent} />
    </Pressable>
  )
}
