jest.mock('@/db/client', () => ({ db: {} }))

import { randomUUID } from 'node:crypto'
import * as Crypto from 'expo-crypto'
import * as Notifications from 'expo-notifications'
import { createSqliteTestDb } from '@/db/testing/sqlite'
import { syncOutbox } from '@/db/schema'
import { useAuthStore } from '@/stores/authStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { RemindersRepository } from '../remindersRepo'
import { nextPendingOccurrence } from '@/utils/recurrence'

let fixture: ReturnType<typeof createSqliteTestDb>
let repo: RemindersRepository
const start = new Date(2026, 11, 5, 9, 15).toISOString()
const daily = { title: 'Утреннее напоминание', remindAt: start, recurrence: 'daily' as const }
const schedule = jest.mocked(Notifications.scheduleNotificationAsync)
const cancel = jest.mocked(Notifications.cancelScheduledNotificationAsync)

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date(2026, 11, 14, 11))
  jest.clearAllMocks()
  useAuthStore.setState({ isHydrated: true, guestMode: true, token: null, isSwitching: false })
  useSettingsStore.setState({ isHydrated: true, notificationsEnabled: true })
  jest.mocked(Crypto.randomUUID).mockImplementation(randomUUID)
  schedule.mockImplementation(async () => randomUUID())
  fixture = createSqliteTestDb()
  repo = new RemindersRepository(fixture.db)
})
afterEach(() => { fixture.close(); jest.useRealTimers() })

it('recovers an overdue daily alarm on restart without creating missed days or outbox entries', async () => {
  const item = await repo.createReminder(daily)
  fixture.db.delete(syncOutbox).run()
  schedule.mockClear()
  expect(await repo.rescheduleAllPending()).toBe(1)
  expect(schedule).toHaveBeenCalledWith(expect.objectContaining({
    trigger: { type: 'daily', hour: 9, minute: 15, channelId: 'default' },
    content: expect.objectContaining({ data: expect.objectContaining({ uuid: item.uuid }) }),
  }))
  expect(fixture.db.select().from(syncOutbox).all()).toEqual([])
  expect(await repo.listReminders()).toHaveLength(1)
})

it('creates one future successor and one pair of outbox writes even for duplicate completion', async () => {
  const item = await repo.createReminder(daily)
  fixture.db.delete(syncOutbox).run()
  await Promise.all([repo.completeReminder(item.uuid), repo.completeReminder(item.uuid)])
  expect(await repo.listReminders({ status: 'pending' })).toMatchObject([
    { remindAt: new Date(2026, 11, 15, 9, 15).toISOString(), recurrence: 'daily' },
  ])
  expect(fixture.db.select().from(syncOutbox).all().map(row => row.operation)).toEqual(['update', 'create'])
  expect(await repo.snoozeReminder(item.uuid, new Date().toISOString())).toBeNull()
})

it('keeps the original daily time in addition to the one-off snooze and cancels both on deletion', async () => {
  const item = await repo.createReminder(daily)
  schedule.mockClear()
  const date = new Date(Date.now() + 600000)
  await repo.snoozeReminder(item.uuid, date.toISOString())
  expect(schedule.mock.calls.map(args => args[0].trigger)).toEqual([
    expect.objectContaining({ type: 'daily', hour: 9, minute: 15 }),
    expect.objectContaining({ type: 'date', date }),
  ])
  cancel.mockClear()
  await repo.deleteReminder(item.uuid)
  expect(cancel).toHaveBeenCalledTimes(2)
})

it('does not ring before a future start and switching recurrence off cancels the daily trigger', async () => {
  const future = new Date(2026, 11, 20, 9, 15)
  await repo.createReminder({ ...daily, remindAt: future.toISOString() })
  expect(schedule.mock.calls[0]?.[0].trigger).toMatchObject({ type: 'date', date: future })
  const item = await repo.createReminder(daily)
  schedule.mockClear()
  await repo.updateReminder(item.uuid, { recurrence: 'none' })
  expect(cancel).toHaveBeenCalledWith(item.notificationId)
  expect(schedule).not.toHaveBeenCalled()
})

it('preserves the next local time if today’s reminder is still ahead', () => {
  expect(nextPendingOccurrence('daily', start, new Date(2026, 11, 14, 8))).toBe(
    new Date(2026, 11, 14, 9, 15).toISOString(),
  )
})

it('rolls back completion and the new date together when writing the outbox fails', async () => {
  const item = await repo.createReminder(daily)
  fixture.db.delete(syncOutbox).run()
  fixture.sqlite.exec(`CREATE TRIGGER reject_next BEFORE INSERT ON sync_outbox
    WHEN NEW.operation = 'create' BEGIN SELECT RAISE(ABORT, 'outbox full'); END;`)
  await expect(repo.completeReminder(item.uuid)).rejects.toThrow()
  expect(await repo.listReminders()).toEqual([expect.objectContaining({ uuid: item.uuid, isCompleted: false })])
  expect(fixture.db.select().from(syncOutbox).all()).toEqual([])
  expect(cancel).not.toHaveBeenCalled()
})

it('restores subsequent daily alarms if the OS rejects one alarm', async () => {
  await repo.createReminder(daily)
  await repo.createReminder({ ...daily, title: 'Второе' })
  schedule.mockClear().mockRejectedValueOnce(new Error('OS rejected alarm'))
  await expect(repo.rescheduleAllPending()).rejects.toThrow('could not be scheduled')
  expect(schedule).toHaveBeenCalledTimes(2)
})

it('replaces a future first date with a recurring alarm when the app returns', async () => {
  const future = new Date(2026, 11, 20, 9, 15)
  const item = await repo.createReminder({ ...daily, remindAt: future.toISOString() })
  const originalId = await schedule.mock.results[0]!.value
  expect(item.notificationId).toBe('daily-start:' + originalId)
  jest.setSystemTime(new Date(2026, 11, 20, 10))
  await repo.resumeDailyAlarms()
  await repo.resumeDailyAlarms()
  expect(cancel).toHaveBeenCalledWith(originalId)
  expect(schedule).toHaveBeenCalledTimes(2)
  expect(schedule.mock.calls[1]?.[0].trigger).toMatchObject({ type: 'daily', hour: 9, minute: 15 })
})
