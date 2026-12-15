import type { Language } from '@/i18n'
import { validNames } from './dictation'

export interface VoiceNoteDraft { title: string; body: string }

// Vosk emits words without punctuation. Keep the original text after the first
// standalone field delimiter, including later uses of “текст” or “сохранить”.
const grammar = {
  ru: {
    // The small Russian model can hear «новые заметка» after a pause.
    start: /^(?:новая|новые)\s+заметка[\s,:. —–-]+заголовок[\s,:. —–-]+/i,
    divider: /(?:^|[\s,:. —–-]+)текст(?:[\s,:. —–-]+|$)/i,
    save: /^(сохранить|сохранить заметку|подтверждаю)$/i,
    cancel: /^отмена$/i,
  },
  en: {
    start: /^new\s+note[\s,:. —–-]+title[\s,:. —–-]+/i,
    divider: /(?:^|[\s,:. —–-]+)(?:text|body)(?:[\s,:. —–-]+|$)/i,
    save: /^(save|save note|confirm)$/i,
    cancel: /^cancel$/i,
  },
}

export function parseVoiceNote(input: string, language: Language): VoiceNoteDraft | null {
  const pattern = grammar[language]
  const phrase = input.trim()
  const prefix = pattern.start.exec(phrase)
  if (!prefix) return null
  const rest = phrase.slice(prefix[0].length)
  const split = pattern.divider.exec(rest)
  if (!split) return null
  const title = rest.slice(0, split.index).trim()
  const body = rest.slice(split.index + split[0].length).trim()
  return title && body ? { title, body } : null
}

export const canSaveVoiceNote = ({ title, body }: VoiceNoteDraft): boolean =>
  validNames([title]) && body.trim().length > 0

// Only interpret a separate, final confirmation utterance as an action.
export function noteDecision(input: string, language: Language): 'save' | 'cancel' | null {
  const command = input.trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ')
  const pattern = grammar[language]
  if (pattern.save.test(command)) return 'save'
  return pattern.cancel.test(command) ? 'cancel' : null
}
