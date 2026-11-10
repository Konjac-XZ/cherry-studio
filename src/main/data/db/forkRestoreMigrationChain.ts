import type { AppliedMigration } from './restore/appliedChain'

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

/** Accept only the bundled chain or the exact known personal-preview history, including older prefixes. */
export function isCompatibleRestoreChain(
  chain: readonly AppliedMigration[],
  bundled: readonly AppliedMigration[]
): boolean {
  if (isPrefix(chain, bundled)) return true
  if (!SKIPPED_UPSTREAM_RECEIPTS.every((skipped) => bundled.some((item) => matches(item, skipped)))) return false

  const historical = [
    ...bundled.filter((item) => !SKIPPED_UPSTREAM_RECEIPTS.some((skipped) => matches(item, skipped))),
    ...RETIRED_RECEIPTS
  ].sort((a, b) => a.folderMillis - b.folderMillis)
  return isPrefix(chain, historical)
}

function isPrefix(chain: readonly AppliedMigration[], expected: readonly AppliedMigration[]): boolean {
  return chain.length <= expected.length && chain.every((item, index) => matches(item, expected[index]))
}

function matches(a: AppliedMigration, b: AppliedMigration): boolean {
  return a.folderMillis === b.folderMillis && a.hash === b.hash
}
