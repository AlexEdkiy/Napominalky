import { canSaveVoiceNote, noteDecision, parseVoiceNote } from '../voiceNote'

it.each([
  'Новая заметка, заголовок — Поездка, текст: купить билеты',
  'новая заметка заголовок Поездка текст купить билеты',
  'новые заметка заголовок Поездка текст купить билеты',
  'НОВАЯ ЗАМЕТКА. Заголовок: Поездка. ТЕКСТ — купить билеты',
])('parses a single utterance without translating content: %s', phrase => {
  expect(parseVoiceNote(phrase, 'ru')).toEqual({ title: 'Поездка', body: 'купить билеты' })
})

it('preserves subsequent field words, line breaks and commands inside the note', () => {
  expect(parseVoiceNote('новая заметка заголовок Контекст встречи текст сохранить текст\nотмена', 'ru'))
    .toEqual({ title: 'Контекст встречи', body: 'сохранить текст\nотмена' })
  expect(parseVoiceNote('New note, title: Trip, text: save the text.', 'en'))
    .toEqual({ title: 'Trip', body: 'save the text.' })
})

it.each(['новая задача заголовок дела текст тест', 'создать новую заметку', 'текст без команды',
  'новая заметка заголовок текст тело', 'новая заметка заголовок дело текст',
  'новая заметка заголовок дело текстовый файл', 'новая заметка текст тело заголовок дело',
])('rejects unsupported or incomplete input: %s', phrase => {
  expect(parseVoiceNote(phrase, 'ru')).toBeNull()
})

it('requires a separate unambiguous save decision and a valid title', () => {
  expect(noteDecision('Сохранить заметку.', 'ru')).toBe('save')
  expect(noteDecision('не сохранить', 'ru')).toBeNull()
  expect(noteDecision('отмена', 'ru')).toBe('cancel')
  expect(noteDecision('save', 'en')).toBe('save')
  expect(noteDecision('save', 'ru')).toBeNull()
  expect(canSaveVoiceNote({ title: 'а'.repeat(256), body: 'тест' })).toBe(false)
  expect(canSaveVoiceNote({ title: 'тест', body: ' ' })).toBe(false)
})
