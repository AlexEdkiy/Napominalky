/** Opt-in: real Laravel/PostgreSQL on loopback, real mobile repositories/SQLite/outbox.
 * Only HTTP transport and native modules are adapted for Node. See DEV-26 report.
 */
jest.mock('@/db/client', () => ({ get db() { return mockDb } }))
jest.mock('@/api/syncApi', () => ({ syncApi: { pushChanges: jest.fn(), getChanges: jest.fn() } }))
jest.mock('@/services/netStatus', () => ({ getIsOnline: jest.fn(async () => true) }))

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { randomUUID } from 'node:crypto'
import * as Crypto from 'expo-crypto'
import { syncApi } from '@/api/syncApi'
import { createSqliteTestDb } from '@/db/testing/sqlite'
import type { Database } from '@/db/client'
import * as Notifications from 'expo-notifications'
import { RemindersRepository } from '@/db/repositories/remindersRepo'
import { NotesRepository } from '@/db/repositories/notesRepo'
import { syncEngine } from '../syncEngine'
import { getLastPulledRevision, getLastSyncedAt } from '../syncMeta'
import { ShoppingListsRepository } from '@/db/repositories/shoppingListsRepo'
import { ItemCommentsRepository } from '@/db/repositories/itemCommentsRepo'
import { shoppingLists, shoppingListItems, syncOutbox } from '@/db/schema'
import type { SyncChangesResponse, SyncPushResult } from '@/types/sync'
import { pushChanges } from '../pushChanges'
import { pullChanges } from '../pullChanges'
import { createSyncSession } from '../syncSession'
import { useAuthStore } from '@/stores/authStore'
import { useSettingsStore } from '@/stores/settingsStore'

const base = process.env['SYNC_INTEGRATION_URL']
const integration = base ? describe : describe.skip
const send = syncApi.pushChanges as jest.MockedFunction<typeof syncApi.pushChanges>
const receive = syncApi.getChanges as jest.MockedFunction<typeof syncApi.getChanges>
let token = ''
let mockDb: Database

const http = <T,>(path: string, method = 'GET', body?: unknown): Promise<T> => {
  const url = new URL(`${base}/api/v1${path}`)
  if (url.hostname !== '127.0.0.1' || url.protocol !== 'http:') throw new Error('Disposable loopback API required')
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers: {
      Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}`,
    } }, (res) => {
      let text = ''
      res.on('data', (chunk: Buffer) => { text += chunk.toString() })
      res.on('end', () => {
        if ((res.statusCode ?? 500) >= 400) {
          reject(Object.assign(new Error(`HTTP ${res.statusCode}`), {
            isAxiosError: res.statusCode === 403,
            response: { status: res.statusCode, data: res.statusCode === 403 ? JSON.parse(text) : null },
          }))
          return
        }
        resolve(JSON.parse(text) as T)
      })
    })
    req.on('error', reject)
    req.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

integration('DEV-26 mobile SQLite → real backend → SQLite', () => {
  let fixture: ReturnType<typeof createSqliteTestDb>
  let repo: ShoppingListsRepository
  const queued = () => fixture.db.select().from(syncOutbox).all()
  const transport: typeof syncApi.pushChanges = async (device, name, changes) => {
    const result = await http<{ data: SyncPushResult }>('/sync/push', 'POST', {
      device_uuid: device, device_name: name, changes,
    })
    return result.data
  }
  beforeAll(async () => {
    token = (await http<{ data: { token: string } }>('/auth/login', 'POST', {
      email: 'dev26@example.test', password: 'test-password-26',
    })).data.token
  })
  beforeEach(() => {
    fixture = createSqliteTestDb()
    mockDb = fixture.db
    repo = new ShoppingListsRepository(fixture.db)
    ;(Crypto.randomUUID as jest.Mock).mockImplementation(randomUUID)
    send.mockReset().mockImplementation(transport)
    receive.mockReset().mockImplementation((since) => http<SyncChangesResponse>(`/sync/changes?since=${since}`))
    useAuthStore.setState({ token, accountId: 'test-owner', guestMode: false, isSwitching: false,
      syncEnabled: true, isHydrated: true })
    useSettingsStore.setState({ syncEnabled: true, isHydrated: true })
  })
  afterEach(() => { fixture.close(); jest.restoreAllMocks() })

  it('DEV-24/B delivers REST and offline notes across one-record pages without echoing them', async () => {
    await pullChanges(fixture.db)
    const start = await getLastPulledRevision(fixture.db)
    const notes = new NotesRepository(fixture.db)
    const local = await notes.createNote({ title: 'Offline', body: 'Waiting', isPinned: true })
    expect(queued()).toHaveLength(1)
    const remote = await http<{ data: { uuid: string } }>('/notes', 'POST', {
      title: 'Web', body: 'First', color: '#91d177',
    })
    await pushChanges(fixture.db)
    expect(queued()).toHaveLength(0)
    expect(await getLastPulledRevision(fixture.db)).toBe(start)

    receive.mockClear().mockImplementation((since) =>
      http<SyncChangesResponse>(`/sync/changes?since=${since}&limit=1`))
    await pullChanges(fixture.db)
    expect(receive.mock.calls).toHaveLength(2)
    expect(receive.mock.calls[0]?.[0]).toBe(start)
    expect(receive.mock.calls[1]?.[0]).toBeGreaterThan(start)
    expect(await notes.getNoteByUuid(remote.data.uuid)).toMatchObject({
      title: 'Web', body: 'First', color: '#91d177',
    })
    expect(await notes.getNoteByUuid(local.uuid)).toMatchObject({
      title: 'Offline', body: 'Waiting', isPinned: true,
    })
    const last = await getLastPulledRevision(fixture.db)
    await pullChanges(fixture.db)
    expect(await getLastPulledRevision(fixture.db)).toBe(last)
    expect(queued()).toEqual([])
  }, 30000)

  it('MOB-80 keeps SQLite and outbox while the web pauses sync and resumes after profile refresh', async () => {
    const notes = new NotesRepository(fixture.db)
    await pullChanges(fixture.db)
    const start = await getLastPulledRevision(fixture.db)
    const local = await notes.createNote({ title: 'Offline while paused', body: 'Keep my draft' })
    const pending = queued()
    const toggle = (enabled: boolean) => http('/settings/sync', 'PATCH', { sync_enabled: enabled })
    await toggle(false)
    try {
      expect(await syncEngine.sync()).toEqual({ ok: false, error: 'sync_disabled' })
      expect(queued()).toEqual(pending)
      expect(await getLastPulledRevision(fixture.db)).toBe(start)
      expect(await getLastSyncedAt(fixture.db)).toBeNull()
      expect(await notes.getNoteByUuid(local.uuid)).toMatchObject({ body: 'Keep my draft' })
      expect(await syncEngine.sync({ force: true })).toEqual({ ok: false, error: 'sync_disabled' })
      expect(send).toHaveBeenCalledTimes(1)
      await expect(http('/sync/changes?since=0')).rejects.toThrow('HTTP 403')
      const status = await http<{ data: { sync_enabled: boolean } }>('/sync/status')
      expect(status.data).toEqual({ sync_enabled: false, task_statuses_enabled: true, cursor: null })
      await http('/notes', 'POST', { title: 'In the browser', body: 'REST remains open' })
    } finally {
      await toggle(true)
    }
    await useAuthStore.getState().rehydrateUser(async () =>
      (await http<{ data: import('@/types/auth').User }>('/auth/me')).data)
    expect(await syncEngine.sync()).toMatchObject({ ok: true, pushed: 1 })
    expect(queued()).toEqual([])
    expect((await notes.listNotes()).some(row => row.title === 'In the browser')).toBe(true)
    const server = await http<SyncChangesResponse>('/sync/changes?since=0')
    expect(server.data.notes.filter(row => row.uuid === local.uuid)).toMatchObject([{ body: 'Keep my draft' }])
  }, 30000)

  it('MOB-79 resumes at the committed page after SQLite failure and database reopen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mob79-'))
    const path = join(dir, 'phone.db')
    let phone = createSqliteTestDb(true, path)
    mockDb = phone.db
    try {
      await pullChanges(phone.db)
      const start = await getLastPulledRevision(phone.db)
      const createNote = async (title: string) => (await http<{ data: { uuid: string } }>('/notes', 'POST', {
        title, body: 'From web', color: '#91d177',
      })).data.uuid
      const first = await createNote('First page')
      const second = await createNote('Second page')
      receive.mockClear().mockImplementation((since) =>
        http<SyncChangesResponse>(`/sync/changes?since=${since}&limit=1`))
      phone.sqlite.exec(`CREATE TEMP TRIGGER reject_note BEFORE INSERT ON notes WHEN NEW.title = 'Second page'
        BEGIN SELECT RAISE(ABORT, 'fixture failure'); END;`)
      expect(await syncEngine.sync()).toMatchObject({ ok: false, error: 'sync_page_failed' })
      const committed = await getLastPulledRevision(phone.db)
      expect(committed).toBeGreaterThan(start)
      expect(await getLastSyncedAt(phone.db)).toBeNull()

      phone.close()
      phone = createSqliteTestDb(false, path)
      mockDb = phone.db
      const notes = new NotesRepository(phone.db)
      expect(await getLastPulledRevision(phone.db)).toBe(committed)
      expect(await notes.getNoteByUuid(first)).toMatchObject({ title: 'First page' })
      expect(await notes.getNoteByUuid(second)).toBeNull()
      expect(await syncEngine.sync({ force: true })).toMatchObject({ ok: true })
      expect(receive.mock.calls.map(([since]) => since)).toEqual([start, committed, committed])
      expect(await notes.getNoteByUuid(second)).toMatchObject({ title: 'Second page', body: 'From web', color: '#91d177' })
      expect(await getLastPulledRevision(phone.db)).toBeGreaterThan(committed)
      expect(phone.db.select().from(syncOutbox).all()).toEqual([])
    } finally {
      mockDb = fixture.db
      phone.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)

  it.each(['list', 'item'])('DEV-27 retains the batch until the missing %s arrives', async (missing) => {
    const origin = createSqliteTestDb()
    try {
      // The phone knows the parent locally, but only the other replica can send it.
      const source = new ShoppingListsRepository(origin.db)
      const list = await source.createList({ title: 'Offline list', type: 'goods' })
      fixture.db.insert(shoppingLists).values(origin.db.select().from(shoppingLists).all()).run()
      const notes = new NotesRepository(fixture.db)
      const note = await notes.createNote({ title: 'Pending', body: 'First edit' })
      const item = await (missing === 'item' ? source : repo).addItem(list.uuid, { name: 'Milk' })
      if (missing === 'item') {
        fixture.db.insert(shoppingListItems).values(origin.db.select().from(shoppingListItems).all()).run()
      }
      const comments = new ItemCommentsRepository(fixture.db)
      const comment = await comments.addComment(item.uuid, 'Two bottles')
      const pending = queued()
      expect(pending.map((row) => row.entityUuid)).toEqual(
        missing === 'item' ? [note.uuid, comment.uuid] : [note.uuid, item.uuid, comment.uuid],
      )
      send.mockImplementationOnce(async (...args) => {
        await notes.updateNote(note.uuid, { body: 'Last edit' })
        return transport(...args)
      })
      expect(await syncEngine.sync()).toMatchObject({ ok: false, error: expect.stringContaining('HTTP 422') })
      expect(receive).not.toHaveBeenCalled()
      expect(await getLastSyncedAt(fixture.db)).toBeNull()
      expect(await getLastPulledRevision(fixture.db)).toBe(0)
      expect(send).toHaveBeenCalledTimes(1)
      expect(queued().slice(0, pending.length)).toEqual(pending)
      expect(queued()).toHaveLength(pending.length + 1)
      expect(await notes.getNoteByUuid(note.uuid)).toMatchObject({ body: 'Last edit' })
      expect(await comments.listComments(item.uuid)).toMatchObject([{ body: 'Two bottles' }])
      const before = await http<SyncChangesResponse>('/sync/changes?since=0')
      expect(before.meta.has_more).toBe(false)
      expect(before.data.notes.some((row) => row.uuid === note.uuid)).toBe(false)

      await pushChanges(origin.db)
      expect(await syncEngine.sync()).toMatchObject({ ok: true, pushed: pending.length + 1 })
      expect(await getLastSyncedAt(fixture.db)).toBeTruthy()
      expect(queued()).toEqual([])
      expect(await pushChanges(fixture.db)).toBeNull()
      const after = await http<SyncChangesResponse>('/sync/changes?since=0')
      expect(after.data.notes.filter((row) => row.uuid === note.uuid)).toMatchObject([{ body: 'Last edit' }])
      expect(after.data.shopping_list_items.filter((row) => row.uuid === item.uuid))
        .toMatchObject([{ name: 'Milk', shopping_list_uuid: list.uuid }])
      expect(after.data.shopping_list_item_comments?.filter((row) => row.uuid === comment.uuid))
        .toMatchObject([{ body: 'Two bottles', shopping_list_item_uuid: item.uuid }])
      await pullChanges(fixture.db)
      expect(await comments.listComments(item.uuid)).toMatchObject([{ body: 'Two bottles' }])
      expect(queued()).toEqual([])
    } finally {
      origin.close()
    }
  }, 30000)

  const create = async (count: number, manual: boolean, type: 'tasks' | 'goods' = 'tasks') => {
    const list = await repo.createList({ title: 'Synthetic deletion regression', type })
    if (manual) await repo.setListStatus(list.uuid, 'in_progress')
    for (let index = 0; index < count; index++) {
      await repo.addItem(list.uuid, { name: `Synthetic item ${index}`,
        deadline: '2026-12-25', reminderAt: '2026-12-25T09:00:00Z' })
    }
    expect((await pushChanges(fixture.db))?.conflicts).toEqual([])
    await pullChanges(fixture.db)
    send.mockClear()
    return list.uuid
  }

  it('MOB-81 keeps the last item status and manual task status across account visibility changes', async () => {
    const uuid = await create(2, true)
    const [item, completed] = await repo.listItems(uuid)
    await repo.setItemStatus(item!.uuid, 'postponed')
    await repo.setItemStatus(completed!.uuid, 'done')
    const pending = queued()
    const cursor = await getLastPulledRevision(fixture.db)
    const toggle = async (enabled: boolean) => {
      await http('/settings/task-statuses', 'PATCH', { task_statuses_enabled: enabled })
      await useAuthStore.getState().rehydrateUser(async () =>
        (await http<{ data: import('@/types/auth').User }>('/auth/me')).data)
      expect(useAuthStore.getState().user?.task_statuses_enabled).toBe(enabled)
    }
    await toggle(false)
    try {
      expect(queued()).toEqual(pending)
      expect(await getLastPulledRevision(fixture.db)).toBe(cursor)
      await pushChanges(fixture.db)
      await pullChanges(fixture.db)
    } finally {
      await toggle(true)
    }
    expect(await repo.getListByUuid(uuid)).toMatchObject({ status: 'in_progress', statusIsManual: true })
    expect(await repo.listItems(uuid)).toEqual(expect.arrayContaining([
      expect.objectContaining({ uuid: item!.uuid, status: 'postponed', isChecked: false }),
      expect.objectContaining({ uuid: completed!.uuid, status: 'done', isChecked: true }),
    ]))
    expect(queued()).toEqual([])
  }, 30000)

  it.each([[23, true, 'tasks'], [23, false, 'tasks'], [501, true, 'tasks'], [23, false, 'goods']] as const)(
    'deletes %i items (manual=%s, type=%s), survives a lost response and reaches another client', async (count, manual, type) => {
      const uuid = await create(count, manual, type)
      const other = createSqliteTestDb()
      try {
        await pullChanges(other.db)
        await repo.deleteList(uuid)
        expect(queued()).toHaveLength(count + 1)
        // Offline: no exchange happened, all mutations are still queued.
        expect(await repo.getListByUuid(uuid)).toBeNull()
        // Server commits, but the response is lost before the client can acknowledge.
        send.mockImplementationOnce(async (...args) => {
          await transport(...args)
          throw new Error('simulated lost response')
        })
        await expect(pushChanges(fixture.db)).rejects.toThrow('simulated lost response')
        expect(queued()).toHaveLength(count + 1)
        expect((await pushChanges(fixture.db))?.conflicts).toEqual([])
        expect(queued()).toHaveLength(0)
        if (count > 500) expect(send.mock.calls.map((call) => call[2].length)).toEqual([500, 500, 2])
        await pullChanges(fixture.db)
        await pullChanges(other.db)
        expect(await repo.getListByUuid(uuid)).toBeNull()
        expect(await new ShoppingListsRepository(other.db).getListByUuid(uuid)).toBeNull()
        expect(await new ShoppingListsRepository(other.db).listItems(uuid)).toEqual([])
        const web = await http<{ data: Array<{ uuid: string }> }>('/shopping-lists?per_page=100')
        expect(web.data.some((list) => list.uuid === uuid)).toBe(false)
      } finally { other.close() }
    }, 60000,
  )

  it('preserves a new edit made during the request', async () => {
    const uuid = await create(1, false)
    expect((await repo.getListByUuid(uuid))?.status).toBe('new')
    await repo.updateList(uuid, { title: 'First edit' })
    send.mockImplementationOnce(async (...args) => {
      const ack = await transport(...args)
      await repo.updateList(uuid, { title: 'Edit during request' })
      return ack
    })
    await pushChanges(fixture.db)
    expect(queued()).toHaveLength(1)
    expect((await repo.getListByUuid(uuid))?.title).toBe('Edit during request')
    await pushChanges(fixture.db)
    await pullChanges(fixture.db)
    expect((await repo.getListByUuid(uuid))?.title).toBe('Edit during request')
  })

  it('receives a derived status after a remote item edit even with a millisecond local parent clock', async () => {
    const uuid = await create(1, false)
    const item = (await repo.listItems(uuid))[0]!
    await new Promise((resolve) => setTimeout(resolve, 1100))
    await http(`/shopping-lists/${uuid}/items/${item.uuid}`, 'PUT', { status: 'done' })
    await pullChanges(fixture.db)
    expect((await repo.getListByUuid(uuid))?.status).toBe('done')
    expect((await repo.listItems(uuid))[0]?.isChecked).toBe(true)
  })

  it('preserves a real newer edit from another device when an offline deletion arrives', async () => {
    const uuid = await create(1, true)
    await repo.deleteList(uuid)
    await new Promise((resolve) => setTimeout(resolve, 1100))
    await http(`/shopping-lists/${uuid}`, 'PUT', { title: 'Newer device edit' })
    const result = await pushChanges(fixture.db)
    expect(result?.conflicts).toEqual([expect.objectContaining({ entity_uuid: uuid })])
    expect(queued()).toHaveLength(0)
    await pullChanges(fixture.db)
    expect((await repo.getListByUuid(uuid))?.title).toBe('Newer device edit')
  })

  it.each(['logout', 'switch'])('does not acknowledge an old response after %s', async (action) => {
    const uuid = await create(1, true)
    await repo.deleteList(uuid)
    const queuedBefore = queued()
    const nextAccount = createSqliteTestDb()
    const session = createSyncSession()
    try {
      send.mockImplementationOnce(async (...args) => {
        const result = await transport(...args)
        if (action === 'logout') useAuthStore.setState({ token: null, accountId: null, guestMode: true })
        else {
          mockDb = nextAccount.db
          useAuthStore.setState({ token: 'different-account-token', accountId: 'other-owner' })
        }
        return result
      })
      await expect(pushChanges(fixture.db, session)).rejects.toThrow('sync_cancelled')
      expect(queued()).toEqual(queuedBefore)
      expect(await new ShoppingListsRepository(nextAccount.db).listLists()).toEqual([])
      expect(nextAccount.db.select().from(syncOutbox).all()).toEqual([])
    } finally { session.dispose(); nextAccount.close() }
  })

  it('MOB-84 sends the reviewed items in order to a second device without duplicates on retry', async () => {
    const other = createSqliteTestDb()
    try {
      const list = await repo.createList({ title: 'Voice batch', type: 'goods' })
      const names = ['хлеб', 'сыр', 'чай и кофе']
      repo.addNames(list.uuid, names)
      expect(queued()).toHaveLength(4)
      send.mockImplementationOnce(async (...args) => {
        await transport(...args)
        throw new Error('lost response')
      })
      await expect(pushChanges(fixture.db)).rejects.toThrow()
      expect(queued()).toHaveLength(4)
      await pushChanges(fixture.db)
      expect(queued()).toHaveLength(0)
      await pullChanges(other.db)
      const received = await new ShoppingListsRepository(other.db).listItems(list.uuid)
      expect(received.map(item => item.name)).toEqual(names)
      expect(other.db.select().from(syncOutbox).all()).toEqual([])
    } finally { other.close() }
  })

  it('MOB-82 sends a daily reminder and replaces the alarm after completion on another phone', async () => {
    useSettingsStore.setState({ notificationsEnabled: true })
    const phone = createSqliteTestDb()
    const first = new RemindersRepository(fixture.db)
    const second = new RemindersRepository(phone.db)
    const schedule = jest.mocked(Notifications.scheduleNotificationAsync)
    schedule.mockImplementation(async () => randomUUID())
    const cancel = jest.mocked(Notifications.cancelScheduledNotificationAsync)
    try {
      const item = await first.createReminder({
        title: 'Daily test', remindAt: '2020-12-05T07:30:00Z', recurrence: 'daily',
      })
      expect(await syncEngine.sync({ force: true })).toMatchObject({ ok: true, pushed: 1 })
      const payload = send.mock.calls[0]![2][0]!.payload
      expect(payload).not.toHaveProperty('notification_id')
      expect(payload).not.toHaveProperty('calendar_event_id')
      const previous = await first.getReminderByUuid(item.uuid)
      expect(previous?.notificationId).toBeTruthy()
      mockDb = phone.db
      expect(await syncEngine.sync({ force: true })).toMatchObject({ ok: true })
      const local = await second.getReminderByUuid(item.uuid)
      expect(local?.notificationId).toBeTruthy()
      expect(local?.notificationId).not.toBe(previous?.notificationId)
      await second.completeReminder(item.uuid)
      expect(await syncEngine.sync({ force: true })).toMatchObject({ ok: true, pushed: 2 })
      mockDb = fixture.db
      cancel.mockClear()
      expect(await syncEngine.sync({ force: true })).toMatchObject({ ok: true })
      expect(cancel).toHaveBeenCalledWith(previous?.notificationId)
      expect(await first.getReminderByUuid(item.uuid)).toMatchObject({ isCompleted: true, notificationId: null })
      const next = (await first.listReminders({ status: 'pending' })).filter(r => r.title === item.title)
      expect(next).toHaveLength(1)
      expect(Date.parse(next[0]!.remindAt)).toBeGreaterThan(Date.now())
      expect(next[0]!.notificationId).toBeTruthy()
      expect(queued()).toHaveLength(0)
    } finally {
      mockDb = fixture.db
      phone.close()
    }
  })
})
