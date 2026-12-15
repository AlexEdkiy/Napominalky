import { randomUUID } from 'expo-crypto'
import { enqueueOutbox } from './outbox'
import { toSnakeCaseKeys } from '../../utils/snakeCase'
import { databaseScope } from '../databaseScope'
import { activeRepository } from './activeRepository'
import { and, asc, desc, between, eq, isNull, like, lt } from 'drizzle-orm'
import { db as defaultDb, type Database } from '../client'
import { reminders, type ReminderRow } from '../schema/reminders'
import { nextPendingOccurrence, type RecurrenceType } from '../../utils/recurrence'
import { BaseRepository, type SyncTable } from './baseRepo'
import {
  cancelReminder,
  rescheduleReminder,
  DAILY_START,
  canStartDaily,
  type SchedulableReminder,
} from '../../services/notifications'

/** Доменное напоминание: boolean is_completed вместо 0/1. */
export interface Reminder {
  uuid: string
  isFavorite?: boolean
  userId: string | null
  title: string
  notes: string | null
  remindAt: string
  recurrence: RecurrenceType
  isCompleted: boolean
  completedAt: string | null
  snoozedUntil: string | null
  sourceUuid: string | null
  sourceType: string | null
  /** Локальный id запланированного уведомления (не синхронизируется). */
  notificationId: string | null
  /** Локальный id события системного календаря после экспорта (не синхронизируется). */
  calendarEventId: string | null
  serverRevision: number | null
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

/** Данные для создания напоминания (sync-поля проставит baseRepo). */
export interface CreateReminderData {
  title: string
  remindAt: string
  notes?: string | null
  recurrence?: RecurrenceType
  userId?: string | null
  sourceUuid?: string | null
  sourceType?: string | null
}

/** Частичное обновление доменных полей напоминания. */
export type UpdateReminderPatch = Partial<
  Pick<
    CreateReminderData,
    'title' | 'remindAt' | 'notes' | 'recurrence' | 'userId'
  >
>

/** Статус для фильтрации списка напоминаний. */
export type ReminderStatus = 'pending' | 'completed' | 'all'

interface ListRemindersOptions {
  status?: ReminderStatus
}

const bool = (value: number): boolean => value === 1
const flag = (value: boolean): number => (value ? 1 : 0)

const nowIso = (): string => new Date().toISOString()

/** Доменное напоминание → набор полей для планировщика уведомлений. */
const toSchedulable = (reminder: Reminder): SchedulableReminder => ({
  uuid: reminder.uuid,
  title: reminder.title,
  notes: reminder.notes,
  remind_at: reminder.remindAt,
  recurrence: reminder.recurrence,
  snoozed_until: reminder.snoozedUntil,
})

/** Преобразует строку SQLite (0/1) в доменное напоминание с booleans. */
const toReminder = (row: ReminderRow): Reminder => ({
  uuid: row.uuid,
  isFavorite: row.isFavorite === 1,
  userId: row.userId,
  title: row.title,
  notes: row.notes,
  remindAt: row.remindAt,
  recurrence: row.recurrence as RecurrenceType,
  isCompleted: bool(row.isCompleted),
  completedAt: row.completedAt,
  snoozedUntil: row.snoozedUntil,
  sourceUuid: row.sourceUuid,
  sourceType: row.sourceType,
  notificationId: row.notificationId,
  calendarEventId: row.calendarEventId,
  serverRevision: row.serverRevision,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  deletedAt: row.deletedAt,
})

/**
 * Репозиторий напоминаний поверх BaseRepository: мутации идут через base
 * (доменная строка + запись в sync_outbox), чтения — напрямую через db.
 * is_completed хранится как 0/1, конвертируется в boolean на чтении.
 */
export class RemindersRepository {
  private readonly base: BaseRepository<typeof reminders & SyncTable>

  public constructor(
    private readonly db: Database = defaultDb,
    private readonly schedule = rescheduleReminder,
  ) {
    this.base = new BaseRepository(
      reminders as typeof reminders & SyncTable,
      'reminder',
      db,
    )
  }

  public async createReminder(data: CreateReminderData): Promise<Reminder> {
    const row = await this.base.insert({
      title: data.title,
      remindAt: data.remindAt,
      notes: data.notes ?? null,
      recurrence: data.recurrence ?? 'none',
      userId: data.userId ?? null,
      sourceUuid: data.sourceUuid ?? null,
      sourceType: data.sourceType ?? null,
      isCompleted: 0,
      calendarEventId: null,
    } as never)
    const reminder = toReminder(row as ReminderRow)
    const nid = await this.refreshAlarm(row as ReminderRow)
    return { ...reminder, notificationId: nid }
  }

  public async updateReminder(
    uuid: string,
    patch: UpdateReminderPatch,
  ): Promise<Reminder | null> {
    const values: Record<string, unknown> = {}
    if (patch.title !== undefined) values.title = patch.title
    if (patch.remindAt !== undefined) values.remindAt = patch.remindAt
    if (patch.notes !== undefined) values.notes = patch.notes
    if (patch.recurrence !== undefined) values.recurrence = patch.recurrence
    if (patch.userId !== undefined) values.userId = patch.userId

    const current = await this.base.findById(uuid)
    if (current === null) return null
    const oldNotificationId = (current as ReminderRow).notificationId
    if (patch.remindAt !== undefined && patch.remindAt !== current.remindAt) values.snoozedUntil = null

    const row = await this.base.update(uuid, values as never)
    if (row === null) return null
    const reminder = toReminder(row as ReminderRow)

    if (reminder.isCompleted || (patch.remindAt === undefined && patch.recurrence === undefined &&
      patch.title === undefined && patch.notes === undefined)) return reminder
    const nid = await this.refreshAlarm({ ...row as ReminderRow, notificationId: oldNotificationId })
    return { ...reminder, notificationId: nid }
  }

  /** Мягкое удаление: tombstone (deleted_at) + delete-запись в outbox. */
  public async deleteReminder(uuid: string): Promise<Reminder | null> {
    const current = await this.base.findById(uuid)
    const row = await this.base.softDelete(uuid)
    if (row === null) return null
    if (current !== null) {
      await cancelReminder((current as ReminderRow).notificationId)
    }
    return toReminder(row as ReminderRow)
  }

  public async getReminderByUuid(uuid: string): Promise<Reminder | null> {
    const row = await this.base.findById(uuid)
    return row === null ? null : toReminder(row as ReminderRow)
  }

  /** Активные напоминания (без tombstone) с фильтром по статусу; по remind_at. */
  public async listReminders(
    opts: ListRemindersOptions = {},
  ): Promise<Reminder[]> {
    const status = opts.status ?? 'all'
    const filters = [isNull(reminders.deletedAt)]
    if (status === 'pending') filters.push(eq(reminders.isCompleted, 0))
    if (status === 'completed') filters.push(eq(reminders.isCompleted, 1))

    const rows = await this.db
      .select()
      .from(reminders)
      .where(and(...filters))
      .orderBy(desc(reminders.isFavorite), asc(reminders.remindAt), asc(reminders.uuid))
    return rows.map(toReminder)
  }

  /** The completed row and its successor must survive together, including both outbox entries. */
  public async completeReminder(uuid: string): Promise<Reminder | null> {
    const current = await this.base.findById(uuid) as ReminderRow | null
    if (!current || current.isCompleted) return null
    const updatedAt = nowIso()
    const result = this.db.transaction((tx) => {
      const [done] = tx.update(reminders)
        .set({ isCompleted: 1, completedAt: updatedAt, notificationId: null, updatedAt })
        .where(and(eq(reminders.uuid, uuid), eq(reminders.isCompleted, 0), isNull(reminders.deletedAt)))
        .returning().all()
      if (!done) return null
      enqueueOutbox(tx, {
        entityType: 'reminder', entityUuid: uuid, updatedAt,
        operation: 'update', payload: toSnakeCaseKeys(done),
      })
      const source = { ...current, ...done }
      const next = nextPendingOccurrence(source.recurrence as RecurrenceType, source.remindAt, new Date(updatedAt))
      if (!next) return { done, successor: null }
      const [successor] = tx.insert(reminders).values({
        uuid: randomUUID(), updatedAt, isCompleted: 0, remindAt: next,
        title: source.title, notes: source.notes, userId: source.userId,
        recurrence: source.recurrence, isFavorite: source.isFavorite,
        sourceUuid: source.sourceUuid, sourceType: source.sourceType,
      }).returning().all()
      if (!successor) throw new Error('reminder_successor_missing')
      enqueueOutbox(tx, {
        entityType: 'reminder', entityUuid: successor.uuid, updatedAt,
        operation: 'create', payload: toSnakeCaseKeys(successor),
      })
      return { done, successor }
    })
    if (!result) return null
    await cancelReminder(current.notificationId)
    if (result.successor) await this.refreshAlarm(result.successor)
    return toReminder(result.done)
  }

  /**
   * Откладывает напоминание: snoozed_until = переданная ISO-дата. Мутация
   * идёт через base (запись в outbox), т.к. snoozed_until синхронизируется.
   */
  public async snoozeReminder(
    uuid: string,
    snoozedUntilIso: string,
  ): Promise<Reminder | null> {
    const current = await this.base.findById(uuid)
    if (current === null || current.isCompleted) return null
    const oldNotificationId = (current as ReminderRow).notificationId

    const row = await this.base.update(uuid, {
      snoozedUntil: snoozedUntilIso,
    } as never)
    if (row === null) return null
    const reminder = toReminder(row as ReminderRow)

    const nid = await this.refreshAlarm({ ...row as ReminderRow, notificationId: oldNotificationId })
    return { ...reminder, notificationId: nid }
  }

  /**
   * Активные (не выполненные, без tombstone) напоминания в диапазоне
   * remind_at — для календаря. Сортировка по remind_at.
   */
  public async remindersBetween(
    fromIso: string,
    toIso: string,
  ): Promise<Reminder[]> {
    const rows = await this.db
      .select()
      .from(reminders)
      .where(
        and(
          isNull(reminders.deletedAt),
          eq(reminders.isCompleted, 0),
          between(reminders.remindAt, fromIso, toIso),
        ),
      )
      .orderBy(desc(reminders.isFavorite), asc(reminders.remindAt), asc(reminders.uuid))
    return rows.map(toReminder)
  }

  /**
   * Пропущенные напоминания (FR-28): активные (без tombstone), не выполненные,
   * у которых remind_at уже прошёл (< now). Сортировка по remind_at.
   */
  public async missedReminders(): Promise<Reminder[]> {
    const rows = await this.db
      .select()
      .from(reminders)
      .where(
        and(
          isNull(reminders.deletedAt),
          eq(reminders.isCompleted, 0),
          lt(reminders.remindAt, nowIso()),
        ),
      )
      .orderBy(desc(reminders.isFavorite), asc(reminders.remindAt), asc(reminders.uuid))
    return rows.map(toReminder)
  }

  /**
   * Переустанавливает локальные уведомления для всех активных (без tombstone),
   * ежедневных и будущих невыполненных напоминаний. Вызывается при старте приложения (FR-27/28): после
   * перезагрузки устройства/переустановки приложения системные alarm могли
   * быть потеряны — без этого прохода такие напоминания никогда не сработают.
   * Идемпотентна: старый notification_id (если был) отменяется перед
   * планированием нового — дублей не возникает.
   */
  public async rescheduleAllPending(now: Date = new Date()): Promise<number> {
    const rows = await this.db
      .select()
      .from(reminders)
      .where(and(isNull(reminders.deletedAt), eq(reminders.isCompleted, 0)))

    let rescheduledCount = 0
    let failed = false
    for (const row of rows as ReminderRow[]) {
      const reminder = toReminder(row)
      const dateIso = reminder.snoozedUntil ?? reminder.remindAt
      if (reminder.recurrence !== 'daily' && new Date(dateIso).getTime() <= now.getTime()) continue

      try {
        if (await this.refreshAlarm(row)) rescheduledCount += 1
      } catch {
        // Keep restoring unrelated alarms even if the OS rejects this one.
        failed = true
      }
    }
    if (failed) throw new Error('Some reminders could not be scheduled')
    return rescheduledCount
  }

  /** Pull may complete or remove a reminder while a recurring OS alarm is still live. */
  public async refreshSyncedAlarm(uuid: string): Promise<void> {
    const row = this.db.select().from(reminders).where(eq(reminders.uuid, uuid)).get()
    if (row) await this.refreshAlarm(row)
  }

  /** A future first date cannot use DAILY until its local time is the next slot. */
  public async resumeDailyAlarms(): Promise<void> {
    const rows = this.db.select().from(reminders).where(and(
      isNull(reminders.deletedAt), eq(reminders.isCompleted, 0), eq(reminders.recurrence, 'daily'),
      like(reminders.notificationId, DAILY_START + '%'),
    )).all()
    const now = new Date()
    const ready = rows.filter(row => canStartDaily(
      new Date(row.remindAt), row.snoozedUntil ? new Date(row.snoozedUntil) : null, now,
    ))
    const results = await Promise.allSettled(ready.map(row => this.refreshAlarm(row)))
    if (results.some(result => result.status === 'rejected')) throw new Error('Daily alarm restore failed')
  }

  private async refreshAlarm(row: ReminderRow): Promise<string | null> {
    let id: string | null = null
    if (row.deletedAt || row.isCompleted) {
      if (!row.notificationId) return null
      await cancelReminder(row.notificationId)
    } else {
      id = await this.schedule(
        { ...toSchedulable(toReminder(row)), scope: databaseScope(this.db) }, row.notificationId ?? null,
      )
    }
    // A user could have edited the reminder while the native scheduler was running.
    let saved = false
    try {
      const written = this.db.update(reminders).set({ notificationId: id }).where(and(
        eq(reminders.uuid, row.uuid), eq(reminders.updatedAt, row.updatedAt),
        row.notificationId == null ? isNull(reminders.notificationId) : eq(reminders.notificationId, row.notificationId),
      )).returning({ uuid: reminders.uuid }).all()
      saved = written.length > 0
      return saved ? id : null
    } finally {
      if (!saved && id) await cancelReminder(id)
    }
  }

  /**
   * Сохраняет локальный id запланированного уведомления. Поле notification_id
   * НЕ синхронизируется, поэтому пишем напрямую в таблицу, минуя outbox.
   */
  public async setNotificationId(
    uuid: string,
    notificationId: string | null,
  ): Promise<Reminder | null> {
    const [row] = await this.db
      .update(reminders)
      .set({ notificationId })
      .where(eq(reminders.uuid, uuid))
      .returning()
    return row === undefined ? null : toReminder(row as ReminderRow)
  }

  /**
   * Сохраняет id события системного календаря после экспорта. Поле
   * calendar_event_id ЛОКАЛЬНОЕ (устройство-специфичное) и НЕ синхронизируется,
   * поэтому пишем напрямую в таблицу, минуя outbox.
   */
  public async setCalendarEventId(
    uuid: string,
    calendarEventId: string | null,
  ): Promise<Reminder | null> {
    const [row] = await this.db
      .update(reminders)
      .set({ calendarEventId })
      .where(eq(reminders.uuid, uuid))
      .returning()
    return row === undefined ? null : toReminder(row as ReminderRow)
  }
}

/** Singleton поверх дефолтного клиента для использования в хуках/сторах. */
export const remindersRepo = activeRepository((database) => new RemindersRepository(database))
