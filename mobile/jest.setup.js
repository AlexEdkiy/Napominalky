// Глобальные моки нативных Expo-модулей для unit-тестов.

// react-native-gesture-handler (Swipeable строк): официальный jest-мок нативных
// хендлеров — компоненты рендерят детей, жесты no-op.
require('react-native-gesture-handler/jestSetup')

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => '00000000-0000-4000-8000-000000000000'),
  digestStringAsync: jest.fn(async (_alg, data) => `hash:${data}`),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}))

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}))

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(async () => false),
  isEnrolledAsync: jest.fn(async () => false),
  authenticateAsync: jest.fn(async () => ({ success: false, error: 'user_cancel' })),
}))

// Нативный expo-notifications недоступен в jsdom — мокаем планировщик.
// scheduleNotificationAsync по умолчанию возвращает фиксированный id, тесты
// могут переопределить поведение через mock-функции при необходимости.
// getPermissionsAsync по умолчанию granted:true — не ослабляет существующие
// тесты планирования (они не проверяют permission-гейт явно).
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'notif-mock'),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted', canAskAgain: true, expires: 'never' })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted', canAskAgain: true, expires: 'never' })),
  clearLastNotificationResponse: jest.fn(),
  getLastNotificationResponse: jest.fn(() => null),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  setNotificationCategoryAsync: jest.fn(async () => null),
  dismissAllNotificationsAsync: jest.fn(async () => undefined),
  dismissNotificationAsync: jest.fn(async () => undefined),
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily' },
  AndroidImportance: { UNKNOWN: 0, UNSPECIFIED: 1, NONE: 2, MIN: 3, LOW: 4, DEFAULT: 5, HIGH: 6, MAX: 7 },
  AndroidNotificationVisibility: { UNKNOWN: 0, PUBLIC: 1, PRIVATE: 2, SECRET: 3 },
}))

// expo-linear-gradient недоступен в jsdom — проходной View.
jest.mock('expo-linear-gradient', () => {
  const React = require('react')
  const { View } = require('react-native')
  return {
    LinearGradient: ({ children, ...props }) =>
      React.createElement(View, { testID: 'linear-gradient', ...props }, children),
  }
})

// react-native-svg недоступен в jsdom — Svg/Circle/G/Path превращаются в проходной View.
jest.mock('react-native-svg', () => {
  const React = require('react')
  const { View } = require('react-native')
  const passThrough = (testID) => {
    const Component = ({ children, ...props }) =>
      React.createElement(View, { testID, ...props }, children)
    return Component
  }
  return {
    __esModule: true,
    default: passThrough('svg'),
    Svg: passThrough('svg'),
    Circle: passThrough('svg-circle'),
    G: passThrough('svg-g'),
    Path: passThrough('svg-path'),
  }
})

// SafeAreaProvider недоступен в jsdom — отдаём нулевые инсеты и проходные компоненты.
// Отдельные тесты могут переопределить мок через jest.mock в своём файле.
jest.mock('react-native-safe-area-context', () => {
  const React = require('react')
  const insets = { top: 0, bottom: 0, left: 0, right: 0 }
  return {
    SafeAreaProvider: ({ children }) => React.createElement(React.Fragment, null, children),
    SafeAreaView: ({ children }) => React.createElement(React.Fragment, null, children),
    useSafeAreaInsets: () => insets,
    useSafeAreaFrame: () => ({ x: 0, y: 0, width: 0, height: 0 }),
  }
})
