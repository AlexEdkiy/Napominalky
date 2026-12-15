import { randomUUID } from 'node:crypto'
import * as Crypto from 'expo-crypto'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import { QueryClient } from '@tanstack/react-query'
import { getAccountDatabase } from '@/db/accountStorage'
import { registerDatabaseScope, setActiveDatabaseScope } from '@/db/databaseScope'
import { reminders, syncOutbox } from '@/db/schema'
import { createSqliteTestDb } from '@/db/testing/sqlite'
import { useAuthStore, TOKEN_KEY, ACCOUNT_KEY } from '@/stores/authStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { handleNotificationResponse } from '@/hooks/useNotifications'
import { handleBackgroundAction } from '../notificationTask'
import { REMINDER_ACTION_COMPLETE, REMINDER_ACTION_SNOOZE_10M } from '../notifications'

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }))
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn(), isTaskRegisteredAsync: jest.fn(async () => true) }))
jest.mock('@/db/accountStorage', () => ({ GUEST_OWNER: 'guest', getAccountDatabase: jest.fn() }))
jest.mock('@/db/client', () => ({ get db() { return mockFixture.db } }))

let mockFixture: ReturnType<typeof createSqliteTestDb>
const scope = 'napominalki-account-alice.db'
const dismiss = jest.mocked(Notifications.dismissNotificationAsync)
const schedule = jest.mocked(Notifications.scheduleNotificationAsync)
const outbox = () => mockFixture.db.select().from(syncOutbox).all()
const rows = () => mockFixture.db.select().from(reminders).all()
const create = (uuid: string, recurrence = 'none') => mockFixture.db.insert(reminders).values({
  uuid, title: 'test', recurrence, userId: 'alice', remindAt: new Date(Date.now() - 1800000).toISOString(),
  notificationId: 'android-' + uuid, updatedAt: new Date(Date.now() - 3600000).toISOString(),
}).run()
const response = (uuid: string, actionIdentifier = REMINDER_ACTION_COMPLETE, owner = scope) => ({
  actionIdentifier,
  notification: {
    date: Date.now() - 1800000,
    request: { identifier: 'android-' + uuid,
      content: { dataString: JSON.stringify({ type: 'reminder', uuid, scope: owner }) } },
  },
})
beforeEach(() => {
  jest.clearAllMocks()
  jest.useFakeTimers().setSystemTime(new Date(2026, 11, 15, 10, 30))
  mockFixture = createSqliteTestDb()
  registerDatabaseScope(mockFixture.db, scope)
  setActiveDatabaseScope('no-mounted-ui')
  useAuthStore.setState({ token: null, accountId: null, isHydrated: false, guestMode: false, isSwitching: false })
  useSettingsStore.setState({ notificationsEnabled: true, isHydrated: false })
  jest.mocked(getAccountDatabase).mockResolvedValue({ db: mockFixture.db, name: scope, owner: 'alice' })
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async key =>
    key === TOKEN_KEY ? 'fixture' : key === ACCOUNT_KEY ? 'alice' : null)
  jest.mocked(Crypto.randomUUID).mockImplementation(randomUUID)
  schedule.mockImplementation(async () => randomUUID())
})
afterEach(() => {
  mockFixture.close()
  jest.useRealTimers()
  setActiveDatabaseScope('no-mounted-ui')
})

it('handles the two tray actions without mounting any UI and only removes each selected card', async () => {
  create('first')
  create('second')
  await handleBackgroundAction(response('first'))
  expect(rows().map(r => r.isCompleted)).toEqual([1, 0])
  expect(dismiss.mock.calls).toEqual([['android-first']])
  expect(outbox()).toHaveLength(1)
  await handleBackgroundAction(response('second'))
  expect(dismiss.mock.calls).toEqual([['android-first'], ['android-second']])
  expect(rows().map(r => r.isCompleted)).toEqual([1, 1])
  expect(outbox().map(r => [r.entityUuid, r.operation])).toEqual([['first', 'update'], ['second', 'update']])
  expect(useAuthStore.getState().token).toBeNull()
  expect(Notifications.dismissAllNotificationsAsync).not.toHaveBeenCalled()
})

it('handles duplicate daily completions once with the next occurrence and local alarm intact', async () => {
  create('daily', 'daily')
  const tap = response('daily')
  await Promise.all([handleBackgroundAction(tap), handleBackgroundAction(tap)])
  await handleBackgroundAction(tap)
  expect(outbox().map(r => r.operation)).toEqual(['update', 'create'])
  expect(rows().filter(r => !r.isCompleted)).toHaveLength(1)
  expect(schedule).toHaveBeenCalledTimes(1)
  expect(schedule).toHaveBeenCalledWith(expect.objectContaining({
    trigger: expect.objectContaining({ type: 'daily', hour: 10, minute: 0 }),
    content: expect.objectContaining({ data: expect.objectContaining({ scope }) }),
  }))
})

it('snoozes for 10 minutes and ignores replay on opening the app', async () => {
  create('later')
  const tap = response('later', REMINDER_ACTION_SNOOZE_10M)
  await handleBackgroundAction(tap)
  const until = new Date(Date.now() + 600000)
  expect(rows()[0]?.snoozedUntil).toBe(until.toISOString())
  expect(schedule).toHaveBeenCalledWith(expect.objectContaining({ trigger: expect.objectContaining({ date: until }) }))
  jest.advanceTimersByTime(60000)
  await handleBackgroundAction(tap)
  expect(schedule).toHaveBeenCalledTimes(1)
  expect(outbox()).toHaveLength(1)
  expect(rows()[0]?.snoozedUntil).toBe(until.toISOString())
})

it('coalesces a live listener and background task for the same action', async () => {
  setActiveDatabaseScope(scope)
  useAuthStore.setState({ isHydrated: true, accountId: 'alice', token: 'fixture' })
  create('active')
  const tap = response('active', REMINDER_ACTION_SNOOZE_10M)
  const client = new QueryClient()
  const invalidate = jest.spyOn(client, 'invalidateQueries')
  const mapped = { actionIdentifier: tap.actionIdentifier, notification: { ...tap.notification,
    request: { ...tap.notification.request, content: { data: { type: 'reminder', uuid: 'active', scope } } } } }
  await Promise.all([handleBackgroundAction(tap),
    handleNotificationResponse(mapped as unknown as Notifications.NotificationResponse, client)])
  expect(invalidate).toHaveBeenCalled()
  expect(dismiss).toHaveBeenCalledTimes(1)
  expect(outbox()).toHaveLength(1)
  expect(schedule).toHaveBeenCalledTimes(1)
  client.clear()
})

it('rejects invalid input, body taps, disabled notifications, owner mismatches and a session switch', async () => {
  create('private')
  await handleBackgroundAction({})
  await handleBackgroundAction(response('private', Notifications.DEFAULT_ACTION_IDENTIFIER))
  const broken = response('private')
  broken.notification.request.content.dataString = '{'
  await handleBackgroundAction(broken)
  expect(getAccountDatabase).not.toHaveBeenCalled()
  await handleBackgroundAction(response('private', REMINDER_ACTION_COMPLETE, 'another.db'))
  expect(getAccountDatabase).toHaveBeenCalledWith('alice')
  useSettingsStore.setState({ notificationsEnabled: false, isHydrated: true })
  await handleBackgroundAction(response('private'))
  useSettingsStore.setState({ notificationsEnabled: true })
  useAuthStore.setState({ isSwitching: true })
  await handleBackgroundAction(response('private'))
  useAuthStore.setState({ isSwitching: false, isHydrated: true, token: null })
  await handleBackgroundAction(response('private'))
  expect(rows()[0]?.isCompleted).toBe(0)
  expect(outbox()).toEqual([])
  expect(dismiss).not.toHaveBeenCalled()
})

it('leaves the notification for retry on a failed SQLite transaction', async () => {
  create('retry')
  mockFixture.sqlite.exec("CREATE TRIGGER broken BEFORE INSERT ON sync_outbox BEGIN SELECT RAISE(ABORT, 'disk full'); END;")
  await expect(handleBackgroundAction(response('retry'))).rejects.toThrow('disk full')
  expect(rows()[0]?.isCompleted).toBe(0)
  expect(dismiss).not.toHaveBeenCalled()
  mockFixture.sqlite.exec('DROP TRIGGER broken')
  await handleBackgroundAction(response('retry'))
  expect(rows()[0]?.isCompleted).toBe(1)
  expect(dismiss).toHaveBeenCalledWith('android-retry')
})

it('resolves a guest notification only against guest storage without a saved token', async () => {
  const guest = 'napominalki-guest.db'
  registerDatabaseScope(mockFixture.db, guest)
  jest.mocked(SecureStore.getItemAsync).mockResolvedValue(null)
  jest.mocked(getAccountDatabase).mockResolvedValue({ db: mockFixture.db, name: guest, owner: 'guest' })
  create('guest-item')
  mockFixture.db.update(reminders).set({ userId: null }).run()
  await handleBackgroundAction(response('guest-item'))
  expect(rows()[0]?.isCompleted).toBe(0)
  await handleBackgroundAction(response('guest-item', REMINDER_ACTION_COMPLETE, guest))
  expect(getAccountDatabase).toHaveBeenCalledWith('guest')
  expect(rows()[0]?.isCompleted).toBe(1)
  expect(outbox()).toHaveLength(1)
  expect(useAuthStore.getState().guestMode).toBe(false)
})

it('rejects a stale tap if the saved owner changes while Android opens the database', async () => {
  create('old')
  jest.mocked(getAccountDatabase).mockImplementationOnce(async () => {
    jest.mocked(SecureStore.getItemAsync).mockImplementation(async key =>
      key === TOKEN_KEY ? 'new-fixture' : key === ACCOUNT_KEY ? 'bob' : null)
    return { db: mockFixture.db, name: scope, owner: 'alice' }
  })
  await handleBackgroundAction(response('old'))
  expect(rows()[0]?.isCompleted).toBe(0)
  expect(outbox()).toEqual([])
  expect(dismiss).not.toHaveBeenCalled()
})
