import { Platform } from 'react-native'
import * as TaskManager from 'expo-task-manager'
import * as Notifications from 'expo-notifications'

jest.mock('expo-router/entry', () => ({}))
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(), isTaskRegisteredAsync: jest.fn(async () => false),
}))
jest.mock('@/db/client', () => ({ db: {} }))
jest.mock('@/db/accountStorage', () => ({ GUEST_OWNER: 'guest', getAccountDatabase: jest.fn() }))

it('registers Android actions at the real JS entry point before any React component mounts', async () => {
  const previous = Platform.OS
  Platform.OS = 'android'
  try {
    Object.assign(Notifications, { registerTaskAsync: jest.fn(async () => null) })
    const { main } = require('../../../package.json') as { main: string }
    require(main === 'expo-router/entry' ? main : '../../../' + main)
    await Promise.resolve()
    expect(TaskManager.defineTask).toHaveBeenCalledWith('napominalky-reminder-actions', expect.any(Function))
    expect(Notifications.registerTaskAsync).toHaveBeenCalledWith('napominalky-reminder-actions')
  } finally { Platform.OS = previous }
})
