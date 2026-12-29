import { t, useLanguage } from '@/i18n'
import { router, useFocusEffect } from 'expo-router'
import Constants from 'expo-constants'
import * as Application from 'expo-application'
import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'

import { useAuthStore } from '@/stores/authStore'
import { authApi } from '@/api/authApi'
import BaseButton from '@/components/common/BaseButton'
import DarkHeader from '@/components/ui/DarkHeader'
import IconSquare from '@/components/ui/IconSquare'
import SectionLabel from '@/components/ui/SectionLabel'
import { useAuth } from '@/hooks/useAuth'
import { useTheme } from '@/theme'
import { typography } from '@/theme/typography'

export default function ProfileScreen(): React.JSX.Element {
  const language = useLanguage()
  const { colors } = useTheme()
  const { user, isAuthenticated, guestMode, logout, deleteAccount } = useAuth()

  const profileLoading = useAuthStore((s) => s.profileLoading)
  const profileError = useAuthStore((s) => s.profileError)
  const refresh = useCallback(() => {
    void useAuthStore.getState().rehydrateUser(authApi.getMe)
  }, [])
  useFocusEffect(useCallback(() => { refresh() }, [refresh]))
  const displayName = user?.name?.trim() || user?.email || (isAuthenticated ? t("Аккаунт") : t("Гость"))
  const initial = displayName.charAt(0).toUpperCase()
  const isGuest = guestMode || !isAuthenticated

  const handleLogout = (): void => {
    Alert.alert(t("Выйти из аккаунта?"), t("Вы уверены, что хотите выйти?"), [
      { text: t("Отмена"), style: 'cancel' },
      {
        text: t("Выйти"),
        style: 'destructive',
        onPress: () => { logout.mutate() },
      },
    ])
  }

  const handleDeleteAccount = (): void => {
    Alert.alert(
      t("Удалить аккаунт?"),
      t("Аккаунт и все облачные данные будут удалены безвозвратно. Локальные данные гостя останутся на устройстве."),
      [
        { text: t("Отмена"), style: 'cancel' },
        {
          text: t("Удалить аккаунт"),
          style: 'destructive',
          onPress: () => {
            void deleteAccount.mutateAsync().catch(() => {
              Alert.alert(
                t("Не удалось удалить аккаунт"),
                t("Проверьте подключение к интернету и попробуйте ещё раз."),
              )
            })
          },
        },
      ],
    )
  }

  const handleOpenPrivacyPolicy = (): void => {
    const url = language === 'en'
      ? 'https://www.napominalky.ru/en/privacy.html'
      : 'https://www.napominalky.ru/privacy.html'
    void Linking.openURL(url).catch(() => {})
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.screenBg }]}>
      <DarkHeader title={t("Профиль")} onAvatarPress={() => {}} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <AvatarSection
          key={user?.uuid ?? 'guest'}
          avatar={user?.avatar ?? null}
          initial={initial}
          displayName={displayName}
          email={user?.email}
          isGuest={isGuest}
        />

        {isAuthenticated && (profileLoading || profileError) && <View style={styles.section}>
          <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary }}>
            {profileLoading ? t("Обновляем профиль…") : profileError}
          </Text>
          {!profileLoading && <BaseButton label={t("Обновить профиль")} onPress={refresh} variant="secondary" />}
        </View>}

        <View style={styles.section}>
          <SectionLabel text={t("АККАУНТ")} color={colors.textTertiary} />
          {isGuest ? (
            <View style={styles.authButtons}>
              <BaseButton label={t("Войти")} onPress={() => router.push('/(auth)/login')} />
              <BaseButton
                label={t("Зарегистрироваться")}
                onPress={() => router.push('/(auth)/register')}
                variant="secondary"
              />
            </View>
          ) : (
            <View style={styles.authButtons}>
              <BaseButton
                label={t("Выйти")}
                onPress={handleLogout}
                variant="secondary"
                loading={logout.isPending}
                disabled={deleteAccount.isPending}
              />
              <BaseButton
                label={t("Удалить аккаунт")}
                onPress={handleDeleteAccount}
                variant="danger"
                loading={deleteAccount.isPending}
                disabled={logout.isPending}
              />
            </View>
          )}
        </View>

        <View style={styles.section}>
          <SectionLabel text={t("О ПРИЛОЖЕНИИ")} color={colors.textTertiary} />
          <View style={[styles.menuCard, { backgroundColor: colors.surface }]}>
            <MenuRow
              icon="settings-outline"
              iconBg="#DDF1ED"
              iconColor="#0D9488"
              label={t("Настройки")}
              onPress={() => router.push('/settings')}
            />
            <View style={[styles.separator, { backgroundColor: colors.borderSubtle }]} />
            <MenuRow
              icon="lock-closed-outline"
              iconBg="#FCE7E1"
              iconColor="#E26A4D"
              label={t("Безопасность")}
              onPress={() => router.push('/settings/security')}
            />
            <View style={[styles.separator, { backgroundColor: colors.borderSubtle }]} />
            <MenuRow
              icon="document-text-outline"
              iconBg="#E6EFFA"
              iconColor="#2563EB"
              label={t("Политика конфиденциальности")}
              onPress={handleOpenPrivacyPolicy}
            />
          </View>
        </View>

        <VersionLabel colors={colors} />
      </ScrollView>
    </View>
  )
}

interface AvatarSectionProps {
  avatar: string | null
  initial: string
  displayName: string
  email: string | undefined
  isGuest: boolean
}

const AvatarSection: React.FC<AvatarSectionProps> = ({
  avatar,
  initial,
  displayName,
  email,
  isGuest,
}) => {
  useLanguage()
  const { colors } = useTheme()
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [avatar])
  return (
  <View style={styles.avatarSection}>
    <View style={styles.avatarWrap}>
      {avatar && !failed ? <Image accessibilityLabel={t("Фото профиля")} source={{ uri: avatar }}
        onError={() => setFailed(true)} style={{ width: '100%', height: '100%', borderRadius: 32 }} />
        : <Text style={styles.avatarText}>{initial}</Text>}
    </View>
    <Text style={[styles.displayName, { color: colors.textPrimary }]}>{displayName}</Text>
    {email !== undefined ? <Text style={styles.email}>{email}</Text> : null}
    {isGuest ? (
      <View style={styles.guestBadge}>
        <Text style={styles.guestText}>{t("Гостевой режим")}</Text>
      </View>
    ) : null}
  </View>
)
}

interface MenuRowProps {
  icon: React.ComponentProps<typeof Ionicons>['name']
  iconBg: string
  iconColor: string
  label: string
  onPress: () => void
}

const MenuRow: React.FC<MenuRowProps> = ({ icon, iconBg, iconColor, label, onPress }) => {
  useLanguage()
  const { colors } = useTheme()
  return (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    style={({ pressed }) => [styles.menuRow, pressed && styles.menuPressed]}
  >
    <IconSquare
      icon={icon}
      bgColor={iconBg}
      iconColor={iconColor}
      size={38}
      radius={10}
    />
    <Text style={[styles.menuLabel, { color: colors.textPrimary }]}>{label}</Text>
    <Ionicons name="chevron-forward" size={18} color="#9AA6B2" />
  </Pressable>
)
}

interface VersionLabelProps {
  colors: ReturnType<typeof import('@/theme').useTheme>['colors']
}

const VersionLabel: React.FC<VersionLabelProps> = ({ colors }) => {
  useLanguage()
  // versionName/versionCode берём из НАТИВНОЙ сборки (expo-application), а не из
  // app.json: EAS autoIncrement проставляет versionCode на стороне сборки, поэтому
  // Constants.expoConfig его не содержит. nativeBuildVersion = реальный versionCode (14, 15…).
  const version =
    Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? null
  const buildNumber = Application.nativeBuildVersion ?? null
  if (version === null) return null
  const label =
    buildNumber !== null ? t("Версия {0} ({1})", [version, buildNumber]) : t("Версия {0}", [version])
  return <Text style={[styles.versionText, { color: colors.textTertiary }]}>{label}</Text>
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingBottom: 32 },
  avatarSection: { alignItems: 'center', paddingVertical: 24, gap: 10 },
  avatarWrap: {
    width: 96,
    height: 96,
    borderRadius: 32,
    backgroundColor: '#0D9488',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0D9488',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
    elevation: Platform.OS === 'android' ? 6 : 0,
  },
  avatarText: {
    fontSize: 38,
    fontWeight: '800',
    color: '#fff',
  },
  displayName: { ...typography.h2, fontSize: 24, color: '#1B2733' },
  email: { ...typography.body, color: '#76828F' },
  guestBadge: {
    backgroundColor: '#EEF2F6',
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  guestText: { ...typography.bodySm, color: '#76828F', fontWeight: '600' },
  section: { marginHorizontal: 16, marginTop: 20, gap: 10 },
  authButtons: { gap: 10 },
  menuCard: {
    borderRadius: 22,
    shadowColor: '#101828',
    shadowOpacity: 0.05,
    shadowRadius: 26,
    shadowOffset: { width: 0, height: 10 },
    elevation: Platform.OS === 'android' ? 3 : 0,
    overflow: 'hidden',
  },
  separator: { height: 1, marginHorizontal: 16 },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  menuPressed: { opacity: 0.8 },
  menuLabel: { flex: 1, ...typography.body, color: '#1B2733', fontWeight: '600' },
  versionText: {
    ...typography.bodySm,
    textAlign: 'center',
    marginTop: 24,
    marginBottom: 8,
  },
})
