# Agent Note: Manual chat context compaction

Status: implemented

English | [中文](2026-11-07-manual-chat-compaction.zh.md)

## Problem

Ordinary chat only compacts during turn preparation or tool-loop execution. Users cannot request a durable summary while choosing exactly how many recent messages remain verbatim.

## Decision

The chat tool menu exposes **Compact context**, with optional toolbar pinning. A dialog accepts a nonnegative integer, defaulting to four, for the number of recent messages to retain. User and assistant messages count separately on the current branch, after the last clear-context marker. Zero retains none. The command does not submit the draft or generate an assistant reply.

Manual compaction ignores the automatic compression switch and threshold, but respects the context-management master switch and rejects fixed last-N message windows. It uses the configured compression model, falling back to the currently selected chat model. It reuses message conversion, the summary prompt, compression-model budgets, and durable boundary markers. Original messages and attachments remain stored.

Only the prefix outside the retention range enters the summarizer. An existing summary is reusable only when its boundary lies in that prefix. Any deeper summary marker is cleared atomically on commit so the requested suffix becomes verbatim again. Usage anchors describing the old prompt are cleared at and after the new boundary. An unchanged boundary or an empty uncompressed prefix is a reported no-op. When the retention count covers the whole history, existing markers are cleared without a model call, restoring every message verbatim. An empty model response or provider failure is reported as a failure.

The manager admits this operation under its existing topic dispatch lock, rejects unsettled topic work, and tracks admitted compactions for backup-restore pause/drain. Shutdown closes admission, aborts the model call, and waits for admitted work; the abort signal also guards the durable commit. Before commit, a synchronous transaction verifies the topic's active node, assistant ownership, and complete source path against the pre-request snapshot. Conflicting edits, navigation, deletion, and archival cannot publish a stale summary. Agent-session and temporary-chat runtimes retain their existing behavior.

Feature logic lives in new Main orchestration/persistence files, a Renderer hook/dialog, and dedicated IPC schema/handler files. Existing files contain only registration, lifecycle coordination, composer integration, and a thin MessageService-owned atomic write entry. Its independent transaction helper receives the owner’s transaction and path reader; AI code never calls that helper directly. Automatic compression behavior is unchanged.

The user explicitly waived Spec PR, GitHub Approval, and stacked-PR prerequisites for this local implementation. They require fresh GPT-6 Astra review agents after each repair round, followed by remote packaging and download of the installer. No review agent is reused.

## Alternatives considered

- Slash command: ordinary chat's command interaction is not mature enough for the primary entry point.
- Force the existing automatic trigger: it retains a token-budget suffix rather than the requested message count and creates normal-turn placeholders.
- Change the persistent last-N setting: that setting discards earlier context from requests instead of summarizing it.
- Rebuild the entire context pipeline: unnecessary; reuse the existing compression primitives without changing automatic dispatch.

## Consequences

Summarization can omit details; original history and existing attachment access remain available. Large prefixes can be reduced by the existing compressor's input budgeting. Cross-window edits can invalidate a paid summary request; they reject its commit rather than overwriting newer state. The local environment does not authorize Computer Use, so visual/manual app acceptance is separate from component and packaging evidence.

## Verification

- AC1 — Renderer tests in `useManualChatCompaction.test.tsx`, `ChatComposer.test.tsx`, and `ChatComposerSlot.test.tsx` pass (189 tests): the independent command, count input, progress, outcomes, navigation, and existing composer consumers are covered.
- AC2 — `src/main/ai/streamManager/context/__tests__/manualChatCompaction.test.ts` passes against production-migrated SQLite: exact odd/zero retention counts exclude the retained suffix from the model input and preserve message records.
- AC3 — The same database suite verifies repeated boundaries, an overlapping older marker, and restoring the whole verbatim history; `PersistentChatContextProvider.compaction.test.ts` passes its 31 existing consumer tests.
- AC4 — Database and Renderer cases cover no work, empty summaries, provider failures, error feedback, and preserving previous context on failure.
- AC5 — `AiStreamManager.manualCompaction.test.ts` passes 5 admission/drain/shutdown tests; database cases reject edited/navigated paths and incompatible context settings. The existing pause, dispatch, and manager suites also pass.
- AC6 — MyServer-Windows passes 235 Main, 189 Renderer, and 7 Shared focused tests (431 total), plus full Node/Web type checks. Scoped ESLint/Oxlint/format checks, localization, and the complete documentation gate pass locally.
- AC7 — Every review round uses a newly created GPT-6 Astra agent. Accepted shutdown, test-type, pairing, and persistence-ownership findings are repaired; independent review records accompany the installer in `REVIEW.md`.
- AC8 — The signed and signoff-bearing runtime source is packaged on MyServer-Windows as a full global Windows x64 installer (unsigned Authenticode). Workspace and packaged Electron executables pass real SQLite SQL/ABI checks, and packaged runtime resources pass completeness/version checks. The downloaded installer’s exact source revision, byte count, SHA-256, and packaging commands are recorded in `dist/manual-compact-20261107-final/artifact-manifest.json`; the transfer is verified against that manifest.

## Boundary display and restoration extension

The user requests a visible effective compaction boundary with an inspectable summary and a Restore button in the Compact dialog. This extension retains the existing local-workflow waiver, independent downstream files, and thin integration.

Only the deepest effective summary after the current branch's latest clear-context marker is displayed. The divider follows the covered message, outside the reply grid; its information button opens a bounded, scrollable plain-text summary dialog. Old markers and unselected replies do not create duplicate boundaries. Original messages remain expanded and stored.

Restoration uses a separate model-free command to clear every summary and old context-token anchor in the same scope, retaining original messages and automatic compression settings. It is independent of retention count, compression model, and context settings, and reuses existing admission and transaction ownership. A later request can still trigger automatic compression.

Acceptance covers safe summary text, keyboard access, boundary projection and removal, restoration without a model or valid count, original-message and clear-context preservation, and busy/pause admission. The user requires a fresh context-free GPT-6.1 Sol adversarial reviewer each round, followed after Sol approval by fresh independent GPT-6 Astra reviewers; accepted findings are repaired until both stages pass consecutively.
