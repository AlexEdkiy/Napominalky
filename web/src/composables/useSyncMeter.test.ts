import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resetSyncMeterForTests, useSyncMeter } from './useSyncMeter'
import { syncApi } from '@/api/syncApi'
import { resetLkFormsForTests, useLkForms } from '@/composables/useLkForms'

const syncStatus = {
  sync_enabled: true, cursor: 1,
}

describe('useSyncMeter', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    resetSyncMeterForTests()
    resetLkFormsForTests()
  })

  it('sets isSyncing while the request is in flight and records lastSyncedAt on success', async () => {
    let resolveChanges: (() => void) | undefined
    vi.mocked(syncApi.fetchStatus).mockReturnValue(
      new Promise((resolve) => {
        resolveChanges = () => resolve(syncStatus)
      }),
    )
    const { isSyncing, lastSyncedAt, runSync } = useSyncMeter()

    const syncPromise = runSync()
    expect(isSyncing.value).toBe(true)

    resolveChanges?.()
    await syncPromise

    expect(isSyncing.value).toBe(false)
    expect(lastSyncedAt.value).toBeInstanceOf(Date)
    expect(syncApi.fetchStatus).toHaveBeenCalledWith()
  })

  it('clears isSyncing and records an error without throwing when the request fails', async () => {
    vi.mocked(syncApi.fetchStatus).mockRejectedValue(new Error('network down'))
    const { isSyncing, error, runSync } = useSyncMeter()

    await expect(runSync()).resolves.toBeUndefined()

    expect(isSyncing.value).toBe(false)
    expect(error.value).toBe('network down')
  })

  it('ignores a concurrent runSync call while one is already in flight', async () => {
    let resolveChanges: (() => void) | undefined
    vi.mocked(syncApi.fetchStatus).mockReturnValue(
      new Promise((resolve) => {
        resolveChanges = () => resolve(syncStatus)
      }),
    )
    const { runSync } = useSyncMeter()

    const first = runSync()
    const second = runSync()

    resolveChanges?.()
    await Promise.all([first, second])

    expect(syncApi.fetchStatus).toHaveBeenCalledTimes(1)
  })

  it('bumps the tasks/notes/reminders versions after a successful sync so open sections reload', async () => {
    vi.mocked(syncApi.fetchStatus).mockResolvedValue(syncStatus)
    const { runSync } = useSyncMeter()
    const { tasksVersion, notesVersion, remindersVersion } = useLkForms()

    await runSync()

    expect(tasksVersion.value).toBe(1)
    expect(notesVersion.value).toBe(1)
    expect(remindersVersion.value).toBe(1)

    await runSync()

    expect(tasksVersion.value).toBe(2)
    expect(notesVersion.value).toBe(2)
    expect(remindersVersion.value).toBe(2)
  })

  it('does not bump the section versions when the sync request fails', async () => {
    vi.mocked(syncApi.fetchStatus).mockRejectedValue(new Error('network down'))
    const { runSync } = useSyncMeter()
    const { tasksVersion, notesVersion, remindersVersion } = useLkForms()

    await runSync()

    expect(tasksVersion.value).toBe(0)
    expect(notesVersion.value).toBe(0)
    expect(remindersVersion.value).toBe(0)
  })

  it('bumps each section version only once for concurrent runSync calls (overlap guard)', async () => {
    let resolveChanges: (() => void) | undefined
    vi.mocked(syncApi.fetchStatus).mockReturnValue(
      new Promise((resolve) => {
        resolveChanges = () => resolve(syncStatus)
      }),
    )
    const { runSync } = useSyncMeter()
    const { tasksVersion, notesVersion, remindersVersion } = useLkForms()

    const first = runSync()
    const second = runSync()
    resolveChanges?.()
    await Promise.all([first, second])

    expect(tasksVersion.value).toBe(1)
    expect(notesVersion.value).toBe(1)
    expect(remindersVersion.value).toBe(1)
  })

  it('shares state across every consumer (module-level singleton)', async () => {
    vi.mocked(syncApi.fetchStatus).mockResolvedValue(syncStatus)
    const a = useSyncMeter()
    const b = useSyncMeter()

    await a.runSync()

    expect(b.isSyncing.value).toBe(false)
    expect(b.lastSyncedAt.value).toBe(a.lastSyncedAt.value)
  })
})

vi.mock('@/api/syncApi', () => ({
  syncApi: {
    fetchStatus: vi.fn(),
    fetchConflicts: vi.fn(),
  },
}))
