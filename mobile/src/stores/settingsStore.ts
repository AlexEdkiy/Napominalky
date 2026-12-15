import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'

export type Theme = 'light' | 'dark' | 'system'

const SETTINGS_KEY = 'app_settings'

interface SettingsData {
  theme: Theme
  notificationsEnabled: boolean
  syncEnabled: boolean
  voiceEnabled: boolean
}

interface SettingsState extends SettingsData {
  isHydrated: boolean
  notificationsError: string | null
  setVoiceEnabled: (enabled: boolean) => Promise<void>
  setTheme: (theme: Theme) => Promise<void>
  setNotificationsEnabled: (enabled: boolean) => Promise<void>
  setSyncEnabled: (enabled: boolean) => Promise<void>
  hydrate: () => Promise<void>
}

const DEFAULTS: SettingsData = {
  theme: 'system',
  notificationsEnabled: true,
  syncEnabled: false,
  voiceEnabled: false,
}

let pendingWrite = Promise.resolve()
function persist({ theme, notificationsEnabled, syncEnabled, voiceEnabled }: SettingsData): Promise<void> {
  const json = JSON.stringify({ theme, notificationsEnabled, syncEnabled, voiceEnabled })
  const write = pendingWrite.then(() => SecureStore.setItemAsync(SETTINGS_KEY, json))
  pendingWrite = write.catch(() => {})
  return write
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...DEFAULTS,
  isHydrated: false,
  notificationsError: null,

  setTheme: async (theme: Theme): Promise<void> => {
    set({ theme })
    await persist(get())
  },

  setNotificationsEnabled: async (enabled: boolean): Promise<void> => {
    set({ notificationsEnabled: enabled })
    await persist(get())
  },

  setSyncEnabled: async (enabled: boolean): Promise<void> => {
    set({ syncEnabled: enabled })
    await persist(get())
  },

  setVoiceEnabled: async (enabled: boolean): Promise<void> => {
    const previous = get().voiceEnabled
    set({ voiceEnabled: enabled })
    try {
      await persist(get())
    } catch (error) {
      if (get().voiceEnabled === enabled) set({ voiceEnabled: previous })
      throw error
    }
  },

  hydrate: async (): Promise<void> => {
    try {
      const raw = await SecureStore.getItemAsync(SETTINGS_KEY)
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed === 'object' && parsed !== null) {
          const data = parsed as Partial<SettingsData>
          set({
            voiceEnabled: data.voiceEnabled === true,
            theme: isTheme(data.theme) ? data.theme : DEFAULTS.theme,
            notificationsEnabled: typeof data.notificationsEnabled === 'boolean'
              ? data.notificationsEnabled
              : DEFAULTS.notificationsEnabled,
            syncEnabled: typeof data.syncEnabled === 'boolean'
              ? data.syncEnabled
              : DEFAULTS.syncEnabled,
          })
        }
      }
    } catch {
      // Corrupt/unavailable settings must not enable synchronization.
      set({ ...DEFAULTS })
    } finally {
      set({ isHydrated: true })
    }
  },
}))

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system'
}
