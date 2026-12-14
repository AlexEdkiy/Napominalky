jest.mock('@/db/client', () => ({ get db() { return mockDb } }))
jest.mock('@/api/syncApi', () => ({ syncApi: { getChanges: jest.fn(), pushChanges: jest.fn() } }))
jest.mock('@/services/netStatus', () => ({
  getIsOnline: async () => true,
  useNetStatus: () => ({ isOnline: true }),
}))

import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'

import { syncApi } from '@/api/syncApi'
import type { Database } from '@/db/client'
import { NotesRepository } from '@/db/repositories/notesRepo'
import { createSqliteTestDb } from '@/db/testing/sqlite'
import { useLanguageStore } from '@/i18n'
import { syncEngine } from '@/services/sync/syncEngine'
import { getLastPulledRevision, getLastSyncedAt } from '@/services/sync/syncMeta'
import { useAuthStore } from '@/stores/authStore'
import { useSettingsStore } from '@/stores/settingsStore'
import SyncStatus from '../SyncStatus'

let mockDb: Database
let fixture: ReturnType<typeof createSqliteTestDb>
const pull = jest.mocked(syncApi.getChanges)
const queries = new QueryClient()
beforeEach(() => {
  fixture = createSqliteTestDb()
  mockDb = fixture.db
  useAuthStore.setState({ token: 'test-token', accountId: 'owner', syncEnabled: true, isSwitching: false, guestMode: false })
  useSettingsStore.setState({ isHydrated: true, syncEnabled: true })
  useLanguageStore.setState({ language: 'ru' })
  pull.mockReset().mockResolvedValue({
    data: {
      notes: [{ uuid: 'n1', title: 'From server', body: 'Private text', color: null, is_pinned: false,
        is_archived: false, created_at: '2026-01-01T10:00:00Z', updated_at: '2026-01-01T10:00:00Z', deleted_at: null }],
      reminders: [], shopping_lists: [], shopping_list_items: [],
    },
    meta: { cursor: 9, has_more: false },
  })
  fixture.sqlite.exec("CREATE TRIGGER blocked BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT, 'sensitive'); END;")
})
afterEach(async () => {
  await cleanup()
  await syncEngine.stop()
  queries.clear()
  fixture.close()
})
const showStatus = () => render(<QueryClientProvider client={queries}><SyncStatus /></QueryClientProvider>)

it('offers a retry after SQLite failure and clears the notice after a committed page', async () => {
  const view = await showStatus()
  expect(await view.findByText('Синхронизация не завершена')).toBeTruthy()
  expect(view.queryByText(/sensitive|Private text|INSERT INTO/)).toBeNull()
  expect(await getLastPulledRevision(mockDb)).toBe(0)
  expect(await getLastSyncedAt(mockDb)).toBeNull()
  fixture.sqlite.exec('DROP TRIGGER blocked')
  await fireEvent.press(view.getByRole('button', { name: 'Повторить' }))
  await waitFor(() => expect(view.queryByText('Синхронизация не завершена')).toBeNull())
  expect(pull.mock.calls.map(([since]) => since)).toEqual([0, 0])
  expect(await getLastPulledRevision(mockDb)).toBe(9)
  expect(await getLastSyncedAt(mockDb)).toBeTruthy()
  expect(await new NotesRepository(mockDb).getNoteByUuid('n1')).toMatchObject({ title: 'From server' })
})

it('removes the previous account notice on logout and translates the action', async () => {
  useLanguageStore.setState({ language: 'en' })
  const view = await showStatus()
  expect(await view.findByRole('button', { name: 'Retry' })).toBeTruthy()
  await act(async () => { useAuthStore.setState({ token: null, accountId: null }) })
  expect(view.queryByText('Sync incomplete')).toBeNull()
})
