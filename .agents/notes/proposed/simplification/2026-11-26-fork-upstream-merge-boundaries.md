# Agent Note: Isolate fork changes from upstream merge hot spots

Status: proposed

English | [中文](2026-11-26-fork-upstream-merge-boundaries.zh.md)

## Problem

Stable merges repeatedly touch the same migration journal, preference output, tab navigation, model selector, and chat rendering and composition code. These conflicts put unchanged fork behavior and released database compatibility at risk.

## Proposal

Keep fork schema changes outside upstream Drizzle numbering, and keep exact admission for supported backup histories. Use the [existing restore compatibility decision](../../implemented/bug-fix/2026-11-10-fork-backup-restore-chain.md) for released receipts. Compose fork preference additions, overrides, and exclusions at one boundary from deterministic output. Put fork tab policy at the navigation boundary, translate-only model options at their caller, and translation and copy behavior at their consuming components or actions.

## Alternatives considered

- Repeating manual merges keeps the upstream edits small but repeats the compatibility and behavior review every release.
- Full forks of the shared renderer components reduce textual conflicts while increasing the amount of code to keep in sync.

## Acceptance criteria

- AC1 — Fresh, released fork, and supported historical backup databases can use the same fork schema, and fork migrations do not occupy upcoming upstream Drizzle slots (verification: Main database fixtures and Drizzle checks)
- AC2 — The Preference API exposes the same defaults and keys, shared inputs generate reproducibly, and fork edits do not rewrite the upstream preference output (verification: Shared preference tests and generator comparison)
- AC3 — Existing tabs retain singleton routing, fixed state, old-window reattachment, and no new detach entry (verification: renderer navigation regressions)
- AC4 — Translation model selection retains the fixed option and centered selection, and providers retain persisted manual order across statuses (verification: renderer selector and provider regressions)
- AC5 — Text streaming, reasoning copy, chat input translation, and translation selection and image copy keep their existing behavior through their normal entry points (verification: renderer chat and translation regressions)

## Risks

Database receipt conversion must be retryable and reject unknown histories. Moving renderer behavior can change focus order, memoization, copy event handling or request cancellation. Tests use the normal owner and entry point for each behavior.
