import { localSpeech } from '@/services/localSpeech'
import { useSettingsStore } from '@/stores/settingsStore'

/** One device switch gates all app microphones, even in guest mode. */
export function useVoiceMode() {
  const enabled = useSettingsStore(state => state.isHydrated && state.voiceEnabled)
  return enabled ? localSpeech : null
}
