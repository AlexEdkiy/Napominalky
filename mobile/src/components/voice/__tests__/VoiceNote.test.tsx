import { useSettingsStore } from '@/stores/settingsStore'
import React from 'react'
import { Alert, PermissionsAndroid } from 'react-native'
import { act, fireEvent, render } from '@testing-library/react-native'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { router } from 'expo-router'
import { setActiveDatabaseScope } from '@/db/databaseScope'
import { createSqliteTestDb } from '@/db/testing/sqlite'
import { notes, syncOutbox } from '@/db/schema'
import { localSpeech, type VoiceEvent } from '@/services/localSpeech'
import { useLanguageStore } from '@/i18n'
import CreateScreen from '../../../../app/create'
import SettingsScreen from '../../../../app/settings/index'
import NoteForm from '@/components/notes/NoteForm'

jest.mock('@/api/settingsApi', () => ({ settingsApi: { updateSyncEnabled: jest.fn(), updateTaskStatuses: jest.fn() } }))
jest.mock('@/db/client', () => ({ get db() { return mockFixture.db } }))
jest.mock('@/services/localSpeech', () => ({
  localSpeech: { installed: jest.fn(), start: jest.fn(), cancel: jest.fn(), stop: jest.fn(), addListener: jest.fn() },
}))
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null, MaterialIcons: () => null }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }))
jest.mock('@/theme', () => ({ useTheme: () => ({ colors: {} }) }))
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { back: jest.fn(), push: jest.fn() } }))

let mockFixture: ReturnType<typeof createSqliteTestDb>
const engine = jest.mocked(localSpeech!)
const handlers = new Set<(event: VoiceEvent) => void>()
const lastId = () => engine.start.mock.calls.at(-1)![0]
const emit = async (state: VoiceEvent['state'], text: string[], id = lastId()) => {
  await act(() => handlers.forEach(handle => handle({ id, state, text, percent: 0 })))
}
const tick = async (ms: number) => { await act(() => { jest.advanceTimersByTime(ms) }) }
const command = 'новая заметка заголовок поездка текст купить билеты'
const rows = () => mockFixture.db.select().from(notes).all()
const queue = () => mockFixture.db.select().from(syncOutbox).all()
const open = async () => {
  const ui = await render(<QueryClientProvider client={new QueryClient()}><CreateScreen /></QueryClientProvider>)
  await fireEvent.press(ui.getByLabelText('Создать голосом'))
  return ui
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  useSettingsStore.setState({ voiceEnabled: true, isHydrated: true })
  useLanguageStore.setState({ language: 'ru' })
  mockFixture = createSqliteTestDb()
  setActiveDatabaseScope('first')
  handlers.clear()
  engine.installed.mockReturnValue(true)
  engine.start.mockReturnValue(true)
  engine.addListener.mockImplementation((_, cb) => {
    handlers.add(cb)
    return { remove: () => handlers.delete(cb) }
  })
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true)
})
afterEach(() => {
  jest.restoreAllMocks()
  jest.useRealTimers()
  mockFixture.close()
  setActiveDatabaseScope('default')
})

it('creates one local note and one outbox row only after a distinct final voice confirmation', async () => {
  const ui = await open()
  const first = lastId()
  await emit('listening', ['новая заметка'])
  await tick(2200)
  await emit('listening', [command])
  await tick(2000)
  expect(engine.stop).not.toHaveBeenCalled()
  await tick(1500)
  expect(engine.stop).toHaveBeenCalledWith(first)
  await emit('review', ['новая заметка', 'заголовок поездка', 'текст купить билеты'])
  expect(ui.getByLabelText('Заголовок заметки').props.value).toBe('поездка')
  expect(ui.getByLabelText('Текст заметки').props.value).toBe('купить билеты')
  const second = lastId()
  expect(second).not.toBe(first)
  await emit('listening', ['сохранить'])
  await tick(1400)
  expect(engine.stop).toHaveBeenCalledWith(second)
  await emit('review', ['сохранить'], first)
  expect(rows()).toEqual([])
  expect(queue()).toEqual([])
  await emit('review', ['сохранить'], second)
  await emit('review', ['сохранить'], second)
  expect(router.back).toHaveBeenCalledTimes(1)
  expect(rows()).toHaveLength(1)
  expect(rows()[0]).toMatchObject({ title: 'поездка', body: 'купить билеты' })
  expect(queue()).toHaveLength(1)
  expect(JSON.parse(queue()[0]!.payload)).toMatchObject({ uuid: rows()[0]!.uuid, title: 'поездка', body: 'купить билеты' })
})

it('keeps unrecognized commands editable and never invokes autosave', async () => {
  const ui = await open()
  await emit('review', ['новая задача заголовок тест текст ничего'])
  const raw = ui.getByLabelText('Результат диктовки')
  expect(raw.props.value).toContain('новая задача')
  await fireEvent.changeText(raw, command)
  await fireEvent.press(ui.getByText('Разобрать'))
  await fireEvent.changeText(ui.getByLabelText('Текст заметки'), 'исправленный текст')
  await tick(3000)
  expect(rows()).toEqual([])
  await fireEvent.press(ui.getByText('Сохранить'))
  expect(rows()[0]?.body).toBe('исправленный текст')
})

it('does not reopen the mic on manual stop or commit a draft after account switch', async () => {
  const ui = await open()
  await emit('listening', [command])
  await fireEvent.press(ui.getByText('Стоп'))
  await emit('review', [command])
  expect(engine.start).toHaveBeenCalledTimes(1)
  setActiveDatabaseScope('second')
  await fireEvent.press(ui.getByText('Сохранить'))
  expect(rows()).toEqual([])
  expect(queue()).toEqual([])
})

it('cancels by voice and ignores an unsolicited save after cancellation', async () => {
  const ui = await open()
  await emit('review', [command])
  await fireEvent.press(ui.getByText('Подтвердить голосом'))
  await emit('review', ['отмена'])
  await emit('review', ['сохранить'])
  expect(ui.queryByLabelText('Текст заметки')).toBeNull()
  expect(rows()).toEqual([])
})

it('stops the confirmation mic on edit, rolls back a failed save and allows retry', async () => {
  const ui = await open()
  await emit('review', [command])
  await fireEvent.press(ui.getByText('Подтвердить голосом'))
  await fireEvent.changeText(ui.getByLabelText('Заголовок заметки'), 'маршрут')
  expect(engine.cancel).toHaveBeenCalledWith(lastId())
  await emit('review', ['сохранить'])
  expect(rows()).toEqual([])
  mockFixture.sqlite.exec("CREATE TRIGGER broken BEFORE INSERT ON sync_outbox BEGIN SELECT RAISE(ABORT, 'disk full'); END;")
  await fireEvent.press(ui.getByText('Сохранить'))
  expect(rows()).toEqual([])
  expect(ui.getByText('Не удалось сохранить заметку. Попробуйте ещё раз.')).toBeTruthy()
  mockFixture.sqlite.exec('DROP TRIGGER broken')
  await fireEvent.press(ui.getByText('Сохранить'))
  expect(rows()[0]?.title).toBe('маршрут')
  expect(queue()).toHaveLength(1)
})

it('stops listening without saving when the confirmation window expires', async () => {
  const ui = await open()
  await emit('review', [command])
  await fireEvent.press(ui.getByText('Подтвердить голосом'))
  await emit('listening', [])
  await tick(10000)
  expect(engine.cancel).toHaveBeenCalledWith(lastId())
  expect(ui.getByLabelText('Заголовок заметки').props.value).toBe('поездка')
  expect(rows()).toEqual([])
})

it('explains the syntax and the difference between field and command dictation without starting audio', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  const ui = await render(<NoteForm mode="new" onAutoSave={jest.fn()} />)
  await fireEvent.press(ui.getByLabelText('Как продиктовать заметку'))
  expect(alert.mock.calls[0]?.[1]).toContain('Заголовок: Поездка\nТекст: купить билеты')
  expect(alert.mock.calls[0]?.[1]).toContain('только это поле')
  expect(engine.start).not.toHaveBeenCalled()
})

it('enables voice only from local settings and does not restart recording after disabling and enabling', async () => {
  useSettingsStore.setState({ voiceEnabled: false })
  const ui = await render(<QueryClientProvider client={new QueryClient()}>
    <SettingsScreen /><CreateScreen /><NoteForm mode="new" onAutoSave={jest.fn()} />
  </QueryClientProvider>)
  expect(ui.queryByLabelText('Создать голосом')).toBeNull()
  expect(ui.queryByLabelText('Как продиктовать заметку')).toBeNull()
  expect(ui.queryByLabelText('Продиктовать — Текст заметки')).toBeNull()
  await fireEvent(ui.getByLabelText('Голосовой режим'), 'valueChange', true)
  expect(ui.getByLabelText('Как продиктовать заметку')).toBeTruthy()
  expect(ui.getByLabelText('Продиктовать — Текст заметки')).toBeTruthy()
  expect(engine.start).not.toHaveBeenCalled()
  await fireEvent.press(ui.getByLabelText('Создать голосом'))
  await emit('listening', [command])
  await act(() => useSettingsStore.getState().setVoiceEnabled(false))
  expect(engine.cancel).toHaveBeenCalledWith(lastId())
  await emit('review', [command])
  await act(() => useSettingsStore.getState().setVoiceEnabled(true))
  expect(engine.start).toHaveBeenCalledTimes(1)
  expect(rows()).toEqual([])
})

it('offers the guide during voice input and stops listening when it opens', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  const ui = await open()
  await emit('listening', [command])
  await fireEvent.press(ui.getByLabelText('Как продиктовать заметку'))
  expect(engine.stop).toHaveBeenCalledWith(lastId())
  await emit('review', [command])
  expect(engine.start).toHaveBeenCalledTimes(1)
  expect(alert.mock.calls[0]?.[1]).toContain('Новая заметка, заголовок')
  expect(rows()).toEqual([])
})

it('uses English commands and help when the phone app is in English', async () => {
  useLanguageStore.setState({ language: 'en' })
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  const ui = await render(<QueryClientProvider client={new QueryClient()}><CreateScreen /></QueryClientProvider>)
  await fireEvent.press(ui.getByLabelText('Create by voice'))
  expect(engine.start).toHaveBeenCalledWith(expect.any(String), 'en', false)
  await emit('review', ['new note title trip text buy tickets'])
  await fireEvent.press(ui.getByLabelText('How to dictate a note'))
  expect(alert.mock.calls[0]?.[1]).toContain('New note, title')
  await fireEvent.press(ui.getByText('Save'))
  expect(rows()[0]).toMatchObject({ title: 'trip', body: 'buy tickets' })
})
