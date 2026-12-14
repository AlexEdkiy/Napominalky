export const DICTATION_LIMIT = 50
export const TITLE_LIMIT = 255

export const reviewLines = (value: string): string[] =>
  value.split(/\r?\n/).map((part) => part.trim()).filter(Boolean)

export const validNames = (names: readonly string[]): boolean =>
  names.length > 0 && names.length <= DICTATION_LIMIT &&
  names.every(name => name.trim().length > 0 && Array.from(name).length <= TITLE_LIMIT)

export interface Selection { start: number; end: number }

/** RN selection offsets and String.slice both use UTF-16 offsets. Never trim existing text. */
export function insertSpeech(value: string, speech: string, selection?: Selection): string {
  const spoken = speech.trim()
  if (!spoken) return value
  const start = selection?.start ?? value.length
  const end = selection?.end ?? value.length
  const before = value.slice(0, start)
  const after = value.slice(end)
  const left = before && !/[\s([{«—-]$/.test(before) ? ' ' : ''
  const right = after && !/^[\s.,!?:;)}\]»]/.test(after) ? ' ' : ''
  return before + left + spoken + right + after
}
