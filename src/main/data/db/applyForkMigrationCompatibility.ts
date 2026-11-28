import { sql } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'

import { applyForkSchema, hasAppliedForkSchema, hasLegacyHistoryMetadata } from './fork/migrations'
import {
  containsPersonalPreviewReceipt,
  RETIRED_FORK_0027,
  RETIRED_FORK_0030,
  RETIRED_FORK_0042,
  UPSTREAM_AGENT_SESSION_REPLY_LINK_WHEN,
  UPSTREAM_KNOWLEDGE_ORDER_WHEN,
  UPSTREAM_SKILL_MIRROR_WHEN
} from './forkRestoreMigrationChain'
import type { AppliedMigration } from './restore/appliedChain'
import type { DbOrTx, DbType } from './types'

/**
 * Repair schemas created by retired personal V2 preview migrations.
 *
 * Keep this compatibility policy outside the shared migration runner so the
 * downstream migration history has one explicit ownership boundary.
 */
export function prepareForkMigrationCompatibility(db: DbType, migrationsFolder: string): void {
  if (!hasTable(db, '__drizzle_migrations')) return
  const retire0027 = hasRetiredForkReceipt(db, migrationsFolder, RETIRED_FORK_0027)
  const retire0030 = hasRetiredForkReceipt(db, migrationsFolder, RETIRED_FORK_0030)
  const retire0042 = hasRetiredForkReceipt(db, migrationsFolder, RETIRED_FORK_0042)
  const hadForkSchema = retire0027 || retire0030 || retire0042
  if (hadForkSchema) {
    // Keep the copied data, skipped upstream SQL and retired receipts atomic before Drizzle advances.
    db.transaction((tx) => {
      if (retire0027) reconcileSkippedMigration(tx, migrationsFolder, UPSTREAM_KNOWLEDGE_ORDER_WHEN)
      if (retire0030) reconcileSkippedMigration(tx, migrationsFolder, UPSTREAM_SKILL_MIRROR_WHEN)
      applyForkSchema(tx, { moveLegacyHistory: true, preserveModelGroups: true })
      for (const { folderMillis, hash } of [RETIRED_FORK_0027, RETIRED_FORK_0030, RETIRED_FORK_0042]) {
        tx.run(sql`DELETE FROM __drizzle_migrations WHERE created_at = ${folderMillis} AND hash = ${hash}`)
      }
    })
  } else if (
    !hasAppliedForkSchema(db) &&
    hasLegacyHistoryMetadata(db) &&
    containsPersonalPreviewReceipt(
      db.all<AppliedMigration>(sql`SELECT created_at AS folderMillis, hash FROM __drizzle_migrations`)
    )
  ) {
    applyForkSchema(db, { moveLegacyHistory: true, preserveModelGroups: hasMigrationAt(db, 1789804777917) })
  }

  // The retired fork journal skipped upstream's paired-device creation.
  // Restore its baseline before the remote-access migration transforms it.
  if (hasForkMigration0021(db) && !hasTable(db, 'api_gateway_paired_device')) {
    db.run(
      sql.raw(`CREATE TABLE IF NOT EXISTS \`api_gateway_paired_device\` (
      \`id\` text PRIMARY KEY NOT NULL,
      \`name\` text NOT NULL,
      \`platform\` text NOT NULL,
      \`token_hash\` text NOT NULL,
      \`created_at\` integer NOT NULL,
      \`updated_at\` integer NOT NULL
    )`)
    )
    db.run(
      sql.raw(
        'CREATE UNIQUE INDEX IF NOT EXISTS `api_gateway_paired_device_token_hash_unique_idx` ON `api_gateway_paired_device` (`token_hash`)'
      )
    )
  }
}

export function applyForkMigrationCompatibility(db: DbType): void {
  if (hasMigrationAt(db, UPSTREAM_AGENT_SESSION_REPLY_LINK_WHEN)) {
    applyForkSchema(db, { preserveModelGroups: hasMigrationAt(db, 1789804777917) })
  }

  if (hasRetiredPersonalMigrationCollision(db)) {
    ensureColumn(db, 'user_model', 'input_modalities_explicit', 'integer DEFAULT false NOT NULL')
    ensureColumn(
      db,
      'prompt',
      'visibility',
      "text DEFAULT 'global' NOT NULL CHECK (`visibility` IN ('global', 'restricted'))"
    )
    db.run(
      sql.raw(`CREATE TABLE IF NOT EXISTS \`prompt_binding\` (
        \`prompt_id\` text NOT NULL,
        \`target_type\` text NOT NULL,
        \`target_id\` text NOT NULL,
        \`order_key\` text NOT NULL,
        \`created_at\` integer NOT NULL,
        \`updated_at\` integer NOT NULL,
        PRIMARY KEY(\`prompt_id\`, \`target_type\`, \`target_id\`),
        FOREIGN KEY (\`prompt_id\`) REFERENCES \`prompt\`(\`id\`) ON UPDATE no action ON DELETE cascade,
        CONSTRAINT "prompt_binding_target_type_check" CHECK(\`target_type\` IN ('assistant', 'agent'))
      )`)
    )
    db.run(
      sql.raw(
        'CREATE INDEX IF NOT EXISTS `prompt_binding_target_idx` ON `prompt_binding` (`target_type`,`target_id`,`prompt_id`)'
      )
    )
    db.run(
      sql.raw(
        'CREATE INDEX IF NOT EXISTS `prompt_binding_target_order_key_idx` ON `prompt_binding` (`target_type`,`target_id`,`order_key`)'
      )
    )
  }
}

function hasTable(db: DbType, name: string): boolean {
  return db.all(sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ${name} LIMIT 1`).length > 0
}

function ensureColumn(db: DbType, table: string, column: string, definition: string): void {
  const columns = db.all(sql.raw(`PRAGMA table_info(\`${table}\`)`)) as Array<{ name?: string }>
  if (!columns.some((candidate) => candidate.name === column)) {
    db.run(sql.raw(`ALTER TABLE \`${table}\` ADD \`${column}\` ${definition}`))
  }
}

function hasRetiredPersonalMigrationCollision(db: DbType): boolean {
  return hasMigrationAt(db, 1787479168062)
}

function hasForkMigration0021(db: DbType): boolean {
  return hasMigrationAt(db, 1788397124856)
}

function hasMigrationAt(db: DbType, when: number): boolean {
  return db.all(sql`SELECT 1 FROM __drizzle_migrations WHERE created_at = ${when} LIMIT 1`).length > 0
}

function hasRetiredForkReceipt(db: DbType, migrationsFolder: string, retired: AppliedMigration): boolean {
  const legacy = db.all(
    sql`SELECT hash FROM __drizzle_migrations WHERE created_at = ${retired.folderMillis}`
  ) as Array<{ hash: string }>
  if (legacy.length === 0) return false
  if (legacy.length === 1 && legacy[0].hash === retired.hash) return true
  const official = readMigrationFiles({ migrationsFolder }).find((item) => item.folderMillis === retired.folderMillis)
  if (legacy.length === 1 && official?.hash === legacy[0].hash) return false
  throw new Error(`Unrecognized fork migration hash at ${retired.folderMillis}`)
}

function reconcileSkippedMigration(tx: DbOrTx, migrationsFolder: string, skippedWhen: number): void {
  const upstream = readMigrationFiles({ migrationsFolder }).find((migration) => migration.folderMillis === skippedWhen)
  if (!upstream) throw new Error(`Unavailable skipped upstream migration at ${skippedWhen}`)

  // The fork receipt follows the skipped upstream migration chronologically, so reconcile it before Drizzle runs.
  const applied = tx.all<{ hash: string }>(
    sql`SELECT hash FROM __drizzle_migrations WHERE created_at = ${upstream.folderMillis}`
  )
  if (applied.length === 0) {
    for (const statement of upstream.sql) tx.run(sql.raw(statement))
    tx.run(sql`INSERT INTO __drizzle_migrations (hash, created_at) VALUES (${upstream.hash}, ${upstream.folderMillis})`)
  } else if (applied.length !== 1 || applied[0].hash !== upstream.hash) {
    throw new Error(`Unrecognized upstream migration hash at ${skippedWhen}`)
  }
}
