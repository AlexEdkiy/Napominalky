import * as Crypto from 'expo-crypto'
import { and, eq, isNull, max } from 'drizzle-orm'
import { normalizeTaskStatus } from '../../constants/taskStatus'
import { deriveListStatus } from '../../utils/deriveListStatus'
import { validNames } from '../../utils/dictation'
import { toSnakeCaseKeys } from '../../utils/snakeCase'
import type { Database } from '../client'
import { shoppingLists, shoppingListItems } from '../schema'
import { nextUpdatedAt } from './favoritesRepo'
import { enqueueOutbox } from './outbox'

/** One preview = one transaction. Only plain names, never copy a deadline or alarm across items. */
export function appendItems(db: Database, listUuid: string, names: readonly string[]): void {
  if (!validNames(names)) throw new Error('Invalid item names')
  db.transaction(tx => {
    const parent = tx.select().from(shoppingLists)
      .where(and(eq(shoppingLists.uuid, listUuid), isNull(shoppingLists.deletedAt))).get()
    if (!parent) throw new Error('List unavailable')
    const active = and(eq(shoppingListItems.shoppingListUuid, listUuid), isNull(shoppingListItems.deletedAt))
    const last = tx.select({ position: max(shoppingListItems.position) }).from(shoppingListItems)
      .where(active).get()?.position ?? -1
    const updatedAt = new Date().toISOString()
    names.forEach((name, i) => {
      const row = tx.insert(shoppingListItems).values({
        uuid: Crypto.randomUUID(), shoppingListUuid: listUuid, userId: parent.userId,
        name: name.trim(), position: last + i + 1, updatedAt,
      }).returning().get()
      if (!row) throw new Error('Item insert failed')
      enqueueOutbox(tx, { entityType: 'shopping_list_item', operation: 'create',
        entityUuid: row.uuid, updatedAt, payload: toSnakeCaseKeys(row) })
    })
    if (parent.type !== 'tasks' || parent.statusIsManual) return
    const rows = tx.select({ status: shoppingListItems.status }).from(shoppingListItems).where(active).all()
    const status = deriveListStatus(rows.map(row => normalizeTaskStatus(row.status)))
    // Every new item has status new, so an automatically derived list cannot still be done.
    if (status === parent.status && !parent.isCompleted) return
    const changed = tx.update(shoppingLists).set({ status, isCompleted: 0, updatedAt: nextUpdatedAt(parent.updatedAt) })
      .where(eq(shoppingLists.uuid, listUuid)).returning().get()
    if (!changed) throw new Error('List update failed')
    enqueueOutbox(tx, { entityType: 'shopping_list', operation: 'update',
      entityUuid: listUuid, updatedAt: changed.updatedAt, payload: toSnakeCaseKeys(changed) })
  })
}
