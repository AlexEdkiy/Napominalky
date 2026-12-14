/**
 * Тип повторения напоминания. Согласован с backend RecurrenceType
 * (none/daily/weekly/monthly) и колонкой reminders.recurrence.
 */
export type RecurrenceType = 'none' | 'daily' | 'weekly' | 'monthly'

/** Все варианты повторения — для валидации/рендера селектов. */
export const RECURRENCE_TYPES: readonly RecurrenceType[] = [
  'none',
  'daily',
  'weekly',
  'monthly',
] as const

/**
 * Следующее вхождение относительно даты fromIso (ISO-строка).
 *
 * Согласовано с backend RecurrenceType::nextOccurrence: none → null,
 * daily → +1 день, weekly → +1 неделя, monthly → +1 месяц. Чистая функция:
 * исходная дата не мутируется, возвращается новая ISO-строка либо null.
 * Используется в completeReminder для повторяющихся напоминаний.
 */
export const nextOccurrence = (
  recurrence: RecurrenceType,
  fromIso: string,
): string | null => {
  if (recurrence === 'none' || !RECURRENCE_TYPES.includes(recurrence)) return null

  const date = new Date(fromIso)
  switch (recurrence) {
    case 'daily':
      date.setDate(date.getDate() + 1)
      break
    case 'weekly':
      date.setDate(date.getDate() + 7)
      break
    case 'monthly':
      date.setMonth(date.getMonth() + 1)
      break
  }
  return date.toISOString()
}

/** After completion skip missed slots, retaining the original local wall clock. */
export function nextPendingOccurrence(
  recurrence: RecurrenceType,
  fromIso: string,
  now = new Date(),
): string | null {
  if (recurrence === 'none' || !RECURRENCE_TYPES.includes(recurrence)) return null
  const start = new Date(fromIso)
  if (!Number.isFinite(start.getTime())) return null
  if (recurrence === 'daily') {
    const next = new Date(start)
    next.setDate(start.getDate() + 1)
    if (next > now) return next.toISOString()
    next.setFullYear(now.getFullYear(), now.getMonth(), now.getDate())
    next.setHours(start.getHours(), start.getMinutes(), start.getSeconds(), start.getMilliseconds())
    if (next <= now) next.setDate(next.getDate() + 1)
    return next.toISOString()
  }
  let next = nextOccurrence(recurrence, fromIso)
  while (next && Date.parse(next) <= now.getTime()) next = nextOccurrence(recurrence, next)
  return next
}
