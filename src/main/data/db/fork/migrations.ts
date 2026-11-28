import { createHash } from 'node:crypto'

import type Database from 'better-sqlite3'
import { sql } from 'drizzle-orm'

import type { DbOrTx } from '../types'

const translationSchema = [
  `CREATE TABLE IF NOT EXISTS translate_glossary (
    id text PRIMARY KEY NOT NULL,
    source_phrase text NOT NULL,
    target_phrase text NOT NULL,
    target_language text NOT NULL REFERENCES translate_language(lang_code) ON DELETE CASCADE,
    enabled integer DEFAULT true NOT NULL,
    created_at integer NOT NULL,
    updated_at integer NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS translate_glossary_target_language_idx ON translate_glossary(target_language, created_at)',
  `CREATE TABLE translate_history_metadata (
    history_id text PRIMARY KEY NOT NULL REFERENCES translate_history(id) ON DELETE CASCADE,
    model_id text,
    cache_key text
  )`,
  'CREATE INDEX translate_history_metadata_cache_key_idx ON translate_history_metadata(cache_key)'
] as const

const normalizeModelGroups = 'UPDATE user_model SET "group" = NULL WHERE trim("group") = trim(provider_id)'
const findForkTables =
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('__fork_migrations', 'translate_history_metadata', 'translate_glossary')"
const historyMetadataCopy = (modelId: string, cacheKey: string) =>
  `INSERT INTO translate_history_metadata (history_id, model_id, cache_key)
   SELECT id, ${modelId}, ${cacheKey} FROM translate_history
   WHERE ${modelId} IS NOT NULL OR ${cacheKey} IS NOT NULL`
const oldHistoryIndexes = [
  'DROP INDEX IF EXISTS translate_history_model_id_idx',
  'DROP INDEX IF EXISTS translate_history_cache_key_idx'
] as const
const dropHistoryModel = 'ALTER TABLE translate_history DROP COLUMN model_id'
const dropHistoryCache = 'ALTER TABLE translate_history DROP COLUMN cache_key'

export interface ForkMigrationReceipt {
  id: string
  hash: string
}

const translationMigration: ForkMigrationReceipt = {
  id: 'translate-metadata-v1',
  hash: createHash('sha256')
    .update(
      JSON.stringify([
        ...translationSchema,
        historyMetadataCopy('model_id', 'cache_key'),
        ...oldHistoryIndexes,
        dropHistoryModel,
        dropHistoryCache,
        normalizeModelGroups
      ])
    )
    .digest('hex')
}

export function isCompatibleForkMigrationChain(chain: readonly ForkMigrationReceipt[]): boolean {
  return (
    chain.length === 0 ||
    (chain.length === 1 && chain[0].id === translationMigration.id && chain[0].hash === translationMigration.hash)
  )
}

export function readAppliedForkChain(sqlite: Database.Database): ForkMigrationReceipt[] {
  const tables = sqlite.prepare(findForkTables).pluck().all()
  return readForkChain(
    tables,
    () => sqlite.prepare('SELECT id, hash FROM __fork_migrations ORDER BY rowid').all() as ForkMigrationReceipt[]
  )
}

function readForkChain(tables: unknown[], readReceipts: () => ForkMigrationReceipt[]): ForkMigrationReceipt[] {
  if (tables.length === 0 || (tables.length === 1 && tables[0] === 'translate_glossary')) return []
  if (tables.length !== 3) throw new Error('Incomplete fork schema migration history')
  const chain = readReceipts()
  if (chain.length === 0) throw new Error('Empty fork schema migration history')
  return chain
}

export function hasAppliedForkSchema(db: DbOrTx): boolean {
  const tables = db.all<{ name: string }>(sql.raw(findForkTables)).map(({ name }) => name)
  const chain = readForkChain(tables, () =>
    db.all<ForkMigrationReceipt>(sql`SELECT id, hash FROM __fork_migrations ORDER BY rowid`)
  )
  if (!isCompatibleForkMigrationChain(chain)) throw new Error('Unrecognized fork schema migration history')
  return chain.length > 0
}

export function hasLegacyHistoryMetadata(db: DbOrTx): boolean {
  return legacyHistoryColumns(db).some((column) => column.name === 'model_id' || column.name === 'cache_key')
}

export function applyForkSchema(
  db: DbOrTx,
  {
    moveLegacyHistory = false,
    preserveModelGroups = false
  }: { moveLegacyHistory?: boolean; preserveModelGroups?: boolean }
): void {
  db.transaction((tx) => {
    if (hasAppliedForkSchema(tx)) return

    tx.run(sql`CREATE TABLE __fork_migrations (id text PRIMARY KEY NOT NULL, hash text NOT NULL)`)
    for (const statement of translationSchema) tx.run(sql.raw(statement))
    if (moveLegacyHistory) {
      const columns = legacyHistoryColumns(tx)
      const hasModel = columns.some((column) => column.name === 'model_id')
      const hasCache = columns.some((column) => column.name === 'cache_key')
      if (hasModel || hasCache) {
        tx.run(sql.raw(historyMetadataCopy(hasModel ? 'model_id' : 'NULL', hasCache ? 'cache_key' : 'NULL')))
        for (const statement of oldHistoryIndexes) tx.run(sql.raw(statement))
        if (hasModel) tx.run(sql.raw(dropHistoryModel))
        if (hasCache) tx.run(sql.raw(dropHistoryCache))
      }
    }
    if (!preserveModelGroups) tx.run(sql.raw(normalizeModelGroups))
    tx.run(
      sql`INSERT INTO __fork_migrations (id, hash) VALUES (${translationMigration.id}, ${translationMigration.hash})`
    )
  })
}

function legacyHistoryColumns(db: DbOrTx): Array<{ name: string }> {
  return db.all<{ name: string }>(sql`PRAGMA table_info(translate_history)`)
}
