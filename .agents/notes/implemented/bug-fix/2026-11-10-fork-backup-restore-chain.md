# Agent Note: Restore supported personal-preview backup histories

Status: implemented

English | [中文](2026-11-10-fork-backup-restore-chain.zh.md)

## Problem

A backup created by 2.1.10 contains the same 36 migration receipts as its running database, while the installed bundle contains 31 migrations. Eight retired personal-preview receipts and three skipped upstream receipts prevent strict bundled-prefix matching. Both restore staging and preboot promotion reject this supported database as newer than the application.

## Decision

Both gates use `forkRestoreMigrationChain.ts`. Accept a prefix of either the bundled history or the recognized personal-preview history. Construct the latter from the bundled history with eight exact retired timestamp/hash pairs inserted and three exact skipped timestamp/hash pairs removed. Require all three skipped pairs to exist unchanged in the bundle before enabling the exception. Keep actual database receipts in the restore journal; do not rewrite database history.

## Alternatives considered

- Matching application versions alone allows incompatible schemas with identical release labels.
- Accepting arbitrary extra receipts or comparing only the migration tip admits unknown forks.
- Changing only staging leaves the preboot gate rejecting the restore after relaunch.

## Consequences

The recognized historical backup can pass both gates. Unknown receipts, changed hashes, missing intermediate records and ahead-of-code migrations still fail. Later bundled migrations can extend either supported history. Additional historical lineages require separately verified compatibility rules; this exception does not accept every personal-preview database.

## Verification

- Regression — `src/main/data/db/__tests__/forkRestoreMigrationChain.test.ts`: the migration-only fixture from the affected backup passes; canonical and historical prefixes pass; hash changes at every position, missing/reordered/duplicate/unknown receipts and future migrations fail.
- Regression — `src/main/data/db/restore/__tests__/restorePromotion.test.ts`: a real staged SQLite database carrying the historical receipts replaces the live marker, retains the old database as its aside and preserves the receipts.
