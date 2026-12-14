import React from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { t } from '@/i18n'
import { useTheme } from '@/theme'

interface Props {
  label: string
  onPress: () => void
  disabled: boolean
  color?: string
}

/** A single, fixed primary action while the software keyboard occupies the bottom. */
export default function HeaderCreateButton({ label, onPress, disabled, color }: Props) {
  const { colors } = useTheme()
  return (
    <Pressable
      testID="header-create"
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: disabled ? colors.textTertiary : color ?? colors.accent },
        pressed && styles.pressed,
      ]}
    >
      <Text style={styles.label}>{t('Создать')}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: { minHeight: 44, paddingHorizontal: 14, borderRadius: 14, justifyContent: 'center' },
  label: { fontSize: 15, fontWeight: '700', color: '#fff' },
  pressed: { opacity: 0.8 },
})
