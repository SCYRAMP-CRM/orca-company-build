import { expect, it } from 'vitest'
import { BOT_ITEMS_MIGRATIONS } from '../bots/bot-items-schema'
import { migrateSqliteSchema } from '../sqlite/sqlite-schema-write-floor'
import SyncDatabase from '../sqlite/sync-database'
import { applyPrivateOrigin } from './agents-private-origin-schema'

it('accepts only the exact complete private-origin migration from a competing opener', () => {
  const db = new SyncDatabase(':memory:')
  try {
    migrateSqliteSchema(db, BOT_ITEMS_MIGRATIONS)
    const definitions = () =>
      db
        .prepare("SELECT name, sql FROM sqlite_schema WHERE name LIKE 'agents_%' ORDER BY name")
        .all()
    const complete = definitions()
    applyPrivateOrigin(db)
    expect(definitions()).toEqual(complete)
    db.exec('DROP TRIGGER agents_block_private_index')
    const partial = definitions()
    expect(() => applyPrivateOrigin(db)).toThrow(/origin schema differs/)
    expect(definitions()).toEqual(partial)
    db.exec(
      'CREATE TRIGGER agents_block_private_index BEFORE INSERT ON agents_issue BEGIN SELECT 1; END'
    )
    const changed = definitions()
    expect(() => applyPrivateOrigin(db)).toThrow(/origin schema differs/)
    expect(definitions()).toEqual(changed)
  } finally {
    db.close()
  }
})
