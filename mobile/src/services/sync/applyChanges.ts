import { eq } from 'drizzle-orm'

import { db as defaultDb, type Database } from '@/db/client'
import { syncMeta } from '@/db/schema/syncMeta'
import { syncOutbox } from '@/db/schema/syncOutbox'
import type { SyncChangesResponse, SyncEntityType } from '@/types/sync'
import { type EntityMapper, mappers } from './mappers'
import { LAST_PULLED_REVISION } from './syncMeta'

interface ServerRecord {
  uuid: string
  updated_at: string
}

type Writer = Pick<Database, 'select' | 'insert' | 'update'>

/** SQLite может пропустить запись без исключения, например при RAISE(IGNORE). */
const requireWrite = (result: { changes: number }): void => {
  if (result.changes !== 1) throw new Error('sync_write_skipped')
}

const applyBatch = <TServer extends ServerRecord>(
  tx: Writer,
  entity: SyncEntityType,
  mapper: EntityMapper<TServer>,
  records: TServer[],
  pending: ReadonlySet<string>,
): void => {
  const { table } = mapper
  for (const server of records) {
    const key = eq(table.uuid, server.uuid)
    const local = tx.select({ updatedAt: table.updatedAt }).from(table).where(key).get()
    // Сравниваем время, поскольку сервер передаёт микросекунды, а клиент — миллисекунды.
    if (local && Date.parse(server.updated_at) < Date.parse(String(local.updatedAt))) continue

    // За время HTTP-запроса могла появиться новая правка. Дадим следующему push
    // разрешить конфликт, прежде чем заменять локальный текст или применять удаление.
    if (pending.has(`${entity}:${server.uuid}`)) throw new Error('sync_pending_edit')

    const row = mapper.toRow(server)
    requireWrite(local
      ? tx.update(table).set(row as never).where(key).run()
      : tx.insert(table).values(row as never).run())
  }
}

/**
 * В Expo Drizzle транзакция фиксируется при возврате из callback.
 * Все SQL-вызовы внутри синхронные. Исключение откатывает и данные, и курсор.
 */
export const applyChanges = async (
  response: SyncChangesResponse,
  db: Database = defaultDb,
  assertActive: () => void = () => {},
): Promise<void> => {
  assertActive()
  db.transaction((tx) => {
    const { data, meta } = response
    const keys = tx.select({ type: syncOutbox.entityType, uuid: syncOutbox.entityUuid })
      .from(syncOutbox).all()
    const pending = new Set(keys.map(({ type, uuid }) => `${type}:${uuid}`))
    applyBatch(tx, 'note', mappers.note, data.notes, pending)
    applyBatch(tx, 'shopping_list', mappers.shopping_list, data.shopping_lists, pending)
    applyBatch(tx, 'shopping_list_item', mappers.shopping_list_item, data.shopping_list_items, pending)
    applyBatch(tx, 'shopping_list_item_comment', mappers.shopping_list_item_comment,
      data.shopping_list_item_comments ?? [], pending)
    applyBatch(tx, 'reminder', mappers.reminder, data.reminders, pending)

    assertActive()
    const value = String(meta.cursor)
    requireWrite(tx.insert(syncMeta).values({ key: LAST_PULLED_REVISION, value })
      .onConflictDoUpdate({ target: syncMeta.key, set: { value } }).run())
    assertActive()
  })
}
