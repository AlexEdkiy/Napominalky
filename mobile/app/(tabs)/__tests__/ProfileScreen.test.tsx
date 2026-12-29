jest.mock('@/db/client', () => ({ db: {} }))
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.3', nativeBuildVersion: '45' }))
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useFocusEffect: jest.fn() }))
const mockLogoutMutate = jest.fn()
const mockDeleteAccountMutateAsync = jest.fn()
jest.mock('@/hooks/useAuth', () => ({ useAuth: () => {
  const { useAuthStore } = require('@/stores/authStore')
  const state = useAuthStore()
  return {
    user: state.user,
    isAuthenticated: !!state.token,
    guestMode: state.guestMode,
    logout: { mutate: mockLogoutMutate, isPending: false },
    deleteAccount: { mutateAsync: mockDeleteAccountMutateAsync, isPending: false },
  }
} }))
import React from 'react'
import { Alert, Linking } from 'react-native'
import { render, fireEvent, waitFor, act } from '@testing-library/react-native'
import { useLanguageStore } from '@/i18n'
import { useAuthStore } from '@/stores/authStore'
import ProfileScreen from '../profile'

beforeEach(() => {
  jest.clearAllMocks()
  mockDeleteAccountMutateAsync.mockResolvedValue(undefined)
  useLanguageStore.setState({ language: 'ru' })
  useAuthStore.setState({ token: 'fixture', guestMode: false, profileLoading: false, profileError: null, user: null })
})
it('shows account name and the avatar returned by the existing API', async () => {
  useAuthStore.setState({ user: { uuid: 'alice', name: 'Александр', email: 'fixture@example.com', avatar: 'data:image/png;base64,fixture', is_admin: false, sync_enabled: true, created_at: '2026-01-01' } })
  const screen = await render(<ProfileScreen />)
  expect(screen.getByText('Александр')).toBeTruthy()
  expect(screen.getByLabelText('Фото профиля').props.source.uri).toBe('data:image/png;base64,fixture')
  expect(screen.queryByText('Гость')).toBeNull()
  await fireEvent(screen.getByLabelText('Фото профиля'), 'error')
  expect(screen.getByText('А')).toBeTruthy()
})
it('does not call a signed-in account a guest after a network error and offers retry', async () => {
  useAuthStore.setState({ profileError: 'Не удалось обновить профиль. Проверьте подключение.' })
  const screen = await render(<ProfileScreen />)
  expect(screen.getByText('Аккаунт')).toBeTruthy()
  expect(screen.getByText('Обновить профиль')).toBeTruthy()
  expect(screen.queryByText('Гость')).toBeNull()
})
it('retains the guest view when no account is signed in and hides account deletion', async () => {
  useAuthStore.setState({ token: null, guestMode: true })
  const screen = await render(<ProfileScreen />)
  expect(screen.getByText('Гость')).toBeTruthy()
  expect(screen.getByText('Войти')).toBeTruthy()
  expect(screen.queryByText('Удалить аккаунт')).toBeNull()
})
it('confirms and triggers account deletion for authenticated users and shows error alert on failure', async () => {
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  mockDeleteAccountMutateAsync.mockRejectedValueOnce(new Error('offline'))
  const screen = await render(<ProfileScreen />)

  fireEvent.press(screen.getByText('Удалить аккаунт'))
  expect(alertSpy).toHaveBeenCalledWith(
    'Удалить аккаунт?',
    expect.stringContaining('облачные данные будут удалены безвозвратно'),
    expect.any(Array),
  )

  const buttons = alertSpy.mock.calls[0]?.[2]
  const confirmButton = buttons?.find((b) => b.style === 'destructive')
  confirmButton?.onPress?.()

  await waitFor(() => expect(mockDeleteAccountMutateAsync).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(
    'Не удалось удалить аккаунт',
    'Проверьте подключение к интернету и попробуйте ещё раз.',
  ))
  alertSpy.mockRestore()
})
it('opens localized privacy policy URL', async () => {
  const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true)
  const screen = await render(<ProfileScreen />)
  fireEvent.press(screen.getByText('Политика конфиденциальности'))
  expect(openUrlSpy).toHaveBeenCalledWith('https://www.napominalky.ru/privacy.html')

  await act(async () => {
    useLanguageStore.setState({ language: 'en' })
  })
  fireEvent.press(await screen.findByText('Privacy Policy'))
  expect(openUrlSpy).toHaveBeenCalledWith('https://www.napominalky.ru/en/privacy.html')
  openUrlSpy.mockRestore()
})
