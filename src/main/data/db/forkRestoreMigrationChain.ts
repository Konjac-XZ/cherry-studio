import type { AppliedMigration } from './restore/appliedChain'

const FORK_TRANSLATION_MIGRATION_HASH = '9a3c610530fd20c74883ae2703ec1970e49f223c00fb7daad2e6fff4ef4a0656'
export const RETIRED_FORK_0027: AppliedMigration = {
  folderMillis: 1791617038481,
  hash: FORK_TRANSLATION_MIGRATION_HASH
}
export const RETIRED_FORK_0030: AppliedMigration = {
  folderMillis: 1793695489243,
  hash: FORK_TRANSLATION_MIGRATION_HASH
}
export const RETIRED_FORK_0042: AppliedMigration = {
  folderMillis: 1795694400000,
  hash: '03beefe634ffec8526371878556b8e131bed2a4cce813bf79cc12d97f10f3154'
}
export const UPSTREAM_KNOWLEDGE_ORDER_WHEN = 1791545804060
export const UPSTREAM_SKILL_MIRROR_WHEN = 1793181295484
export const UPSTREAM_AGENT_SESSION_REPLY_LINK_WHEN = 1795002061126

// Retired personal previews left these receipts in databases supported by applyForkMigrationCompatibility.
const RETIRED_RECEIPTS: readonly AppliedMigration[] = [
  { folderMillis: 1785946064521, hash: '8b5958bf81b792c33ea4cbfbb98480d1307fdbb46f42ecceb8d9cbe02c3eab9b' },
  { folderMillis: 1785948445971, hash: '4e481cb771360250b3c745d8e779c85f3c19b11f4393fb95ab033c830fec8d93' },
  { folderMillis: 1787143685371, hash: '3534ea9ed9469a07b37284a8e0117eccc0d1168f603d0892e34395d9e1a29712' },
  { folderMillis: 1787378635027, hash: '3534ea9ed9469a07b37284a8e0117eccc0d1168f603d0892e34395d9e1a29712' },
  { folderMillis: 1787479168062, hash: '7c0b1d430c050b257d40e7b99a909ee6a48cc6a987853e8aef5c0b2bf222c152' },
  { folderMillis: 1787991847247, hash: 'c4b68963ca6fe77999474d649699f5db32a7bb74b0d786a813c28151dba0df29' },
  { folderMillis: 1788397124856, hash: 'c4b68963ca6fe77999474d649699f5db32a7bb74b0d786a813c28151dba0df29' },
  { folderMillis: 1789804777917, hash: '875689c868178fc92824504f8a687bd62c2f1a8a9564b7152ed11127e270c384' }
]
const SKIPPED_UPSTREAM_RECEIPTS: readonly AppliedMigration[] = [
  { folderMillis: 1787384459769, hash: '70b26724581d824f4584d297bb0e4d29dec43ffef4a0f57329241933337b885f' },
  { folderMillis: 1787387094750, hash: '1868e1058d8d42b0b4cd8ad4431edd0eeefc956dd4945bdff8ee74ee2d509433' },
  { folderMillis: 1788332276777, hash: '8ad4ea9be87df34972cb68d6086c3c1edd682d7f2de9a27cd70a09739ec2fe3d' }
]

export function containsPersonalPreviewReceipt(chain: readonly AppliedMigration[]): boolean {
  return chain.some((item) => RETIRED_RECEIPTS.some((retired) => matches(item, retired)))
}

/** Accept the bundled chain and the known released fork and personal-preview histories. */
export function isCompatibleRestoreChain(
  chain: readonly AppliedMigration[],
  bundled: readonly AppliedMigration[]
): boolean {
  if (isPrefix(chain, bundled)) return true
  if (matchesRetiredFork(chain, bundled)) return true
  if (!SKIPPED_UPSTREAM_RECEIPTS.every((skipped) => bundled.some((item) => matches(item, skipped)))) return false

  const historical = [
    ...bundled.filter((item) => !SKIPPED_UPSTREAM_RECEIPTS.some((skipped) => matches(item, skipped))),
    ...RETIRED_RECEIPTS
  ].sort((a, b) => a.folderMillis - b.folderMillis)
  return isPrefix(chain, historical) || matchesRetiredFork(chain, historical)
}

function matchesRetiredFork(chain: readonly AppliedMigration[], expected: readonly AppliedMigration[]): boolean {
  const retired = chain.at(-1)
  if (!retired) return false
  for (const [receipt, upstreamWhen, includeUpstream] of [
    [RETIRED_FORK_0027, UPSTREAM_KNOWLEDGE_ORDER_WHEN, false],
    [RETIRED_FORK_0030, UPSTREAM_SKILL_MIRROR_WHEN, false],
    [RETIRED_FORK_0042, UPSTREAM_AGENT_SESSION_REPLY_LINK_WHEN, true]
  ] as const) {
    if (!matches(retired, receipt)) continue
    const index = expected.findIndex((item) => item.folderMillis === upstreamWhen)
    const beforeReceipt = index + Number(includeUpstream)
    return index >= 0 && chain.length === beforeReceipt + 1 && isPrefix(chain.slice(0, -1), expected)
  }
  return false
}

function isPrefix(chain: readonly AppliedMigration[], expected: readonly AppliedMigration[]): boolean {
  return chain.length <= expected.length && chain.every((item, index) => matches(item, expected[index]))
}

function matches(a: AppliedMigration, b: AppliedMigration): boolean {
  return a.folderMillis === b.folderMillis && a.hash === b.hash
}
