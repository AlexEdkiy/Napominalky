import { useSettingsStore } from '@/stores/settingsStore'
import React from 'react'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { PermissionsAndroid } from 'react-native'
import { localSpeech, type VoiceEvent } from '@/services/localSpeech'
import { setActiveDatabaseScope } from '@/db/databaseScope'
import VoiceInput from '../VoiceInput'

jest.mock('@/services/localSpeech', () => ({
  localSpeech: { installed: jest.fn(), start: jest.fn(), cancel: jest.fn(), stop: jest.fn(), addListener: jest.fn() },
}))
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null, MaterialIcons: () => null }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }))
jest.mock('@/theme', () => ({ useTheme: () => ({ colors: {} }) }))

jest.mock('@/db/client', () => ({ db: {} }))
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: {} }))
jest.mock('@/hooks/useShoppingLists', () => ({ useShoppingLists: () => ({ createList: { isPending: false } }) }))
jest.mock('@react-navigation/core', () => ({ useNavigation: () => ({}), usePreventRemove: jest.fn() }))
jest.mock('@react-native-community/datetimepicker', () => () => null)

import NewListScreen from '../../../../app/lists/new'
import QuickAddItem from '@/components/lists/QuickAddItem'
import ReminderForm from '@/components/reminders/ReminderForm'
import NoteForm from '@/components/notes/NoteForm'

const native = jest.mocked(localSpeech!)
let listener: (event: VoiceEvent) => void
const emit = async (state: VoiceEvent['state'], text: string[] = []) => {
  const id = native.start.mock.calls.at(-1)![0]
  await act(() => listener({ id, state, text, percent: 0 }))
}
beforeEach(() => {
  jest.clearAllMocks()
  useSettingsStore.setState({ voiceEnabled: true, isHydrated: true })
  native.installed.mockReturnValue(true)
  native.start.mockReturnValue(true)
  native.addListener.mockImplementation((_, cb) => {
    listener = cb
    return { remove: jest.fn() }
  })
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true)
})
afterEach(() => {
  jest.restoreAllMocks()
  setActiveDatabaseScope('default')
})

it('asks before downloading and waits for a new tap before opening the microphone', async () => {
  native.installed.mockReturnValue(false)
  const screen = await render(<VoiceInput value="" onChange={jest.fn()} label="Задача" />)
  await fireEvent.press(screen.getByLabelText('Продиктовать — Задача'))
  expect(native.start).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByText('Скачать'))
  expect(native.start).toHaveBeenCalledWith(expect.any(String), 'ru', true)
  native.installed.mockReturnValue(true)
  await emit('ready')
  expect(PermissionsAndroid.check).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByText('Говорить'))
  await waitFor(() => expect(native.start).toHaveBeenCalledTimes(2))
})

it('keeps interim speech out of the parent and adds only reviewed lines once', async () => {
  const add = jest.fn()
  const change = jest.fn()
  const screen = await render(<VoiceInput value="" label="Что купить" onAddNames={add} onChange={change} />)
  await fireEvent.press(screen.getByLabelText('Продиктовать — Что купить'))
  await waitFor(() => expect(native.start).toHaveBeenCalled())
  await emit('listening', ['хлеб'])
  await fireEvent.press(screen.getByText('Стоп'))
  expect(native.stop).toHaveBeenCalled()
  await emit('review', ['хлеб', 'сэр'])
  expect(add).not.toHaveBeenCalled()
  await fireEvent.changeText(screen.getByLabelText('Результат диктовки'), 'хлеб\nсыр\nчай и кофе')
  await fireEvent.press(screen.getByText('Добавить (3)'))
  expect(add).toHaveBeenCalledTimes(1)
  expect(add).toHaveBeenCalledWith(['хлеб', 'сыр', 'чай и кофе'])
  expect(change).not.toHaveBeenCalled()
})

it('ignores late results after cancel and does not apply across accounts', async () => {
  const change = jest.fn()
  const screen = await render(<VoiceInput value="Дело" label="Задача" onChange={change} />)
  await fireEvent.press(screen.getByLabelText('Продиктовать — Задача'))
  await waitFor(() => expect(native.start).toHaveBeenCalled())
  await fireEvent.press(screen.getByText('Отмена'))
  expect(native.cancel).toHaveBeenCalled()
  await emit('review', ['лишнее'])
  expect(change).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByLabelText('Продиктовать — Задача'))
  await waitFor(() => expect(native.start).toHaveBeenCalledTimes(2))
  await emit('review', ['срочное'])
  setActiveDatabaseScope('other')
  await fireEvent.press(screen.getByText('Вставить'))
  expect(change).not.toHaveBeenCalled()
})

it('never starts audio if microphone permission is denied', async () => {
  jest.mocked(PermissionsAndroid.check).mockResolvedValue(false)
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED)
  const screen = await render(<VoiceInput value="" label="Текст" onChange={jest.fn()} />)
  await fireEvent.press(screen.getByLabelText('Продиктовать — Текст'))
  await screen.findByText('Настройки')
  expect(native.start).not.toHaveBeenCalled()
})

it('fills a task title and leaves creation to the user', async () => {
  const ui = await render(<NewListScreen />)
  await fireEvent.press(ui.getByLabelText('Продиктовать — Название задачи'))
  await waitFor(() => expect(native.start).toHaveBeenCalled())
  await emit('review', ['оплатить счета'])
  await fireEvent.press(ui.getByText('Вставить'))
  expect(ui.getByLabelText('Название задачи').props.value).toBe('оплатить счета')
})

it('does not save recognized reminder text until the user applies it', async () => {
  const save = jest.fn()
  const ui = await render(<ReminderForm onSubmit={save} />)
  await fireEvent.press(ui.getByLabelText('Продиктовать — Заголовок напоминания'))
  await waitFor(() => expect(native.start).toHaveBeenCalled())
  await emit('review', ['завтра в девять позвонить маме'])
  await fireEvent.press(ui.getByText('Вставить'))
  expect(ui.getByLabelText('Заголовок напоминания').props.value).toBe('завтра в девять позвонить маме')
  expect(save).not.toHaveBeenCalled()
})

it('does not send partial text into the note autosave path', async () => {
  const changed = jest.fn()
  const save = jest.fn()
  const ui = await render(<NoteForm mode="new" onAutoSave={save} onTextChange={changed} />)
  await fireEvent.press(ui.getByLabelText('Продиктовать — Текст заметки'))
  await waitFor(() => expect(native.start).toHaveBeenCalled())
  await emit('listening', ['начало'])
  await emit('review', ['начало', 'и конец'])
  expect(changed).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
  await fireEvent.press(ui.getByText('Вставить'))
  expect(changed).toHaveBeenCalledWith('', 'начало и конец')
})

it('keeps already typed item text and uses a single field instead of batch creation', async () => {
  const add = jest.fn()
  const ui = await render(<QuickAddItem listType="goods" onAdd={add} onAddNames={add} />)
  await fireEvent.changeText(ui.getByLabelText('Что купить'), 'чай')
  await fireEvent.press(ui.getByLabelText('Продиктовать — Что купить'))
  await waitFor(() => expect(native.start).toHaveBeenCalled())
  await emit('review', ['с лимоном'])
  await fireEvent.press(ui.getByText('Вставить'))
  expect(ui.getByLabelText('Что купить').props.value).toBe('чай с лимоном')
  expect(add).not.toHaveBeenCalled()
})
