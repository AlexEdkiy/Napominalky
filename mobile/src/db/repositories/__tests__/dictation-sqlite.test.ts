jest.mock('@/db/client', () => ({ db: {} }))

import { randomUUID } from 'node:crypto'
import * as Crypto from 'expo-crypto'
import { createSqliteTestDb } from '@/db/testing/sqlite'
import { shoppingListItems, syncOutbox } from '@/db/schema'
import { ShoppingListsRepository } from '../shoppingListsRepo'
import { insertSpeech, reviewLines, validNames } from '@/utils/dictation'

let fixture: ReturnType<typeof createSqliteTestDb>
let lists: ShoppingListsRepository
const queue = () => fixture.db.select().from(syncOutbox).all()
beforeEach(() => {
  jest.mocked(Crypto.randomUUID).mockImplementation(randomUUID)
  fixture = createSqliteTestDb()
  lists = new ShoppingListsRepository(fixture.db)
})
afterEach(() => fixture.close())

it('appends all reviewed lines in order with the parent owner, defaults and one queued create per item', async () => {
  const list = await lists.createList({ title: 'Market', type: 'goods', userId: 'owner' })
  await lists.addItem(list.uuid, { name: 'first' })
  fixture.db.delete(syncOutbox).run()
  lists.addNames(list.uuid, reviewLines('  чай и кофе  \n\nхлеб\r\n молоко'))
  const items = await lists.listItems(list.uuid)
  expect(items.map(i => i.name)).toEqual(['first', 'чай и кофе', 'хлеб', 'молоко'])
  expect(items.map(i => i.position)).toEqual([0, 1, 2, 3])
  expect(queue()).toHaveLength(3)
  for (const [index, row] of queue().entries()) {
    expect(row.operation).toBe('create')
    expect(JSON.parse(row.payload)).toMatchObject({
      uuid: items[index + 1]?.uuid, shopping_list_uuid: list.uuid, user_id: 'owner',
      status: 'new', name: items[index + 1]?.name, quantity: 1, position: index + 1,
    })
  }
})

it('reopens automatically completed tasks but respects manual status', async () => {
  const list = await lists.createList({ title: 'Tasks', type: 'tasks' })
  await lists.addItem(list.uuid, { name: 'done', isChecked: true })
  expect((await lists.getListByUuid(list.uuid))?.status).toBe('done')
  fixture.db.delete(syncOutbox).run()
  lists.addNames(list.uuid, ['two'])
  expect((await lists.getListByUuid(list.uuid))?.status).toBe('new')
  expect(queue().map(r => r.entityType)).toEqual(['shopping_list_item', 'shopping_list'])
  await lists.setListStatus(list.uuid, 'done')
  lists.addNames(list.uuid, ['three'])
  expect((await lists.getListByUuid(list.uuid))?.status).toBe('done')
})

it('rolls back all rows on a failure partway through and refuses deleted parents', async () => {
  const list = await lists.createList({ title: 'Market' })
  fixture.db.delete(syncOutbox).run()
  fixture.sqlite.exec("CREATE TRIGGER fail_second BEFORE INSERT ON sync_outbox WHEN (SELECT count(*) FROM sync_outbox) = 1 BEGIN SELECT RAISE(ABORT, 'disk full'); END;")
  expect(() => lists.addNames(list.uuid, ['one', 'two', 'three'])).toThrow('disk full')
  expect(fixture.db.select().from(shoppingListItems).all()).toEqual([])
  expect(queue()).toEqual([])
  await lists.deleteList(list.uuid)
  expect(() => lists.addNames(list.uuid, ['stale'])).toThrow('List unavailable')
})

it('respects selections, non-BMP characters, spaces and punctuation', () => {
  expect(insertSpeech('🚲 по городу', 'едет', { start: 2, end: 2 })).toBe('🚲 едет по городу')
  expect(insertSpeech('первый день.', 'второй', { start: 0, end: 6 })).toBe('второй день.')
  expect(insertSpeech('Запись\n', 'слова')).toBe('Запись\nслова')
  expect(insertSpeech('осталось', '  ', { start: 0, end: 8 })).toBe('осталось')
  expect(validNames(['🍎'.repeat(255)])).toBe(true)
  expect(validNames(['a'.repeat(256)])).toBe(false)
  expect(validNames(Array(51).fill('a'))).toBe(false)
})
