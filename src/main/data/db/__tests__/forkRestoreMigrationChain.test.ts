import { resolveMigrationsPath } from '@test-helpers/db/internal/migrationsPath'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { describe, expect, it } from 'vitest'

import {
  isCompatibleRestoreChain,
  RETIRED_FORK_0027,
  RETIRED_FORK_0030,
  UPSTREAM_KNOWLEDGE_ORDER_WHEN,
  UPSTREAM_SKILL_MIRROR_WHEN
} from '../forkRestoreMigrationChain'
import historical from './fixtures/personalPreviewMigrationChain.json'

const bundled = readMigrationFiles({ migrationsFolder: resolveMigrationsPath() })

describe('restore migration compatibility', () => {
  it('accepts the personal-preview backup rejected by strict bundled-prefix comparison', () => {
    expect(isCompatibleRestoreChain(historical, bundled)).toBe(true)
  })

  it.each([
    [RETIRED_FORK_0027, UPSTREAM_KNOWLEDGE_ORDER_WHEN],
    [RETIRED_FORK_0030, UPSTREAM_SKILL_MIRROR_WHEN]
  ] as const)(
    'accepts the older released fork tip but rejects altered or incomplete histories',
    (retired, skippedWhen) => {
      const baseline = bundled.filter((item) => item.folderMillis < skippedWhen)
      expect(isCompatibleRestoreChain([...baseline, retired], bundled)).toBe(true)
      expect(isCompatibleRestoreChain([...baseline, { ...retired, hash: 'unknown-sql' }], bundled)).toBe(false)
      expect(isCompatibleRestoreChain([...baseline.slice(1), retired], bundled)).toBe(false)
    }
  )

  it('accepts bundled histories and older prefixes of either supported history', () => {
    for (const history of [bundled, historical]) {
      for (let length = 1; length <= history.length; length++) {
        expect(isCompatibleRestoreChain(history.slice(0, length), bundled)).toBe(true)
      }
    }
  })

  it('rejects a changed SQL hash at every position, including retired receipts', () => {
    for (const history of [bundled, historical]) {
      for (let index = 0; index < history.length; index++) {
        const changed = history.map((item, i) => (i === index ? { ...item, hash: 'unknown-sql' } : item))
        expect(isCompatibleRestoreChain(changed, bundled)).toBe(false)
      }
    }
  })

  it('rejects missing, duplicated, reordered and unknown intermediate receipts', () => {
    expect(
      isCompatibleRestoreChain(
        historical.filter((_, index) => index !== 7),
        bundled
      )
    ).toBe(false)
    expect(isCompatibleRestoreChain([...historical.slice(0, 7), ...historical.slice(6)], bundled)).toBe(false)
    const reordered = [...historical]
    ;[reordered[6], reordered[7]] = [reordered[7], reordered[6]]
    expect(isCompatibleRestoreChain(reordered, bundled)).toBe(false)
    expect(
      isCompatibleRestoreChain(
        historical.map((item, index) => (index === 6 ? { ...item, folderMillis: item.folderMillis + 1 } : item)),
        bundled
      )
    ).toBe(false)
  })

  it('rejects ahead-of-code databases but accepts a subsequent migration once bundled', () => {
    const next = { folderMillis: bundled.at(-1)!.folderMillis + 1, hash: 'next-migration' }
    expect(isCompatibleRestoreChain([...bundled, next], bundled)).toBe(false)
    expect(isCompatibleRestoreChain([...bundled, next], [...bundled, next])).toBe(true)
  })

  it('does not hide changed or missing bundled migrations behind the historical exception', () => {
    const skippedWhen = 1787384459769
    expect(
      isCompatibleRestoreChain(
        historical,
        bundled.map((item) => (item.folderMillis === skippedWhen ? { ...item, hash: 'changed' } : item))
      )
    ).toBe(false)
    expect(
      isCompatibleRestoreChain(
        historical,
        bundled.filter((item) => item.folderMillis !== skippedWhen)
      )
    ).toBe(false)
  })
})
