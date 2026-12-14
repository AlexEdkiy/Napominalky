import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { useSyncEngine } from '@/hooks/useSyncEngine'
import { t, useLanguage } from '@/i18n'
import { useTheme } from '@/theme'

/** Общее сообщение без SQL, содержимого записей и текста ответа сервера. */
export default function SyncStatus(): React.JSX.Element | null {
  useLanguage()
  const { colors } = useTheme()
  const { error, isSyncing, syncNow } = useSyncEngine()
  if (!error || error === 'offline') return null

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ backgroundColor: colors.amberBg }}>
      <View style={styles.row}>
        <View style={styles.message} accessibilityLiveRegion="polite">
          <Text style={[styles.title, { color: colors.textPrimary }]}>{t('Синхронизация не завершена')}</Text>
          {error === 'sync_page_failed' && (
            <Text style={{ color: colors.textBody }}>{t('Не все изменения загружены на это устройство.')}</Text>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: isSyncing, disabled: isSyncing }}
          disabled={isSyncing}
          onPress={() => void syncNow()}
          style={styles.retry}
        >
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {isSyncing ? t('Повторяем…') : t('Повторить')}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 6, gap: 12 },
  message: { flex: 1, gap: 2 },
  title: { fontWeight: '600', fontSize: 14 },
  retry: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 6, maxWidth: '40%' },
})
