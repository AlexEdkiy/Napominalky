import { requireOptionalNativeModule } from 'expo'
import { Platform } from 'react-native'
import type { Language } from '@/i18n'

export interface VoiceEvent {
  id: string
  state: 'downloading' | 'ready' | 'listening' | 'review' | 'failed' | 'storage'
  text: string[]
  percent: number
}

export interface LocalSpeech {
  installed(language: Language): boolean
  start(id: string, language: Language, download: boolean): boolean
  stop(id: string): void
  cancel(id: string): void
  addListener(name: 'onVoice', listener: (event: VoiceEvent) => void): { remove: () => void }
}

export const localSpeech = Platform.OS === 'android'
  ? requireOptionalNativeModule<LocalSpeech>('NapominalkyVoice')
  : null
