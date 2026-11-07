# Agent Note: Manual chat context compaction

Status: proposed

English | [中文](2026-11-07-manual-chat-compaction.zh.md)

## Problem

Ordinary chat only compacts during turn preparation or tool-loop execution. Users cannot request a durable summary while choosing exactly how many recent messages remain verbatim.

## Proposal

Expose **Compact context** in the chat composer's tool menu, with optional toolbar pinning. A dialog accepts a nonnegative integer, defaulting to four, for the number of recent messages to retain. User and assistant messages count separately on the current branch, after the last clear-context marker. Zero retains none. The command does not submit the draft or generate an assistant reply.

Manual compaction ignores the automatic compression switch and threshold, but respects the context-management master switch and rejects fixed last-N message windows. It uses the configured compression model, falling back to the currently selected chat model. It reuses message conversion, the summary prompt, compression-model budgets, and durable boundary markers. Original messages and attachments remain stored.

Only the prefix outside the retention range enters the summarizer. An existing summary is reusable only when its boundary lies in that prefix. Any deeper summary marker is cleared atomically on commit so the requested suffix becomes verbatim again. Usage anchors describing the old prompt are cleared at and after the new boundary. An unchanged boundary or an empty uncompressed prefix is a reported no-op. When the retention count covers the whole history, existing markers are cleared without a model call, restoring every message verbatim. An empty model response or provider failure is reported as a failure.

The manager admits this operation under its existing topic dispatch lock, rejects unsettled topic work, and tracks admitted compactions for backup-restore pause/drain. Shutdown closes admission, aborts the model call, and waits for admitted work; the abort signal also guards the durable commit. Before commit, a synchronous transaction verifies the topic's active node, assistant ownership, and complete source path against the pre-request snapshot. Conflicting edits, navigation, deletion, and archival cannot publish a stale summary. Agent-session and temporary-chat runtimes retain their existing behavior.

Feature logic lives in new Main orchestration/persistence files, a Renderer hook/dialog, and dedicated IPC schema/handler files. Existing files contain only registration, lifecycle coordination, and composer integration. Automatic compression behavior is unchanged.

The user explicitly waived Spec PR, GitHub Approval, and stacked-PR prerequisites for this local implementation. They require fresh GPT-6 Astra review agents after each repair round, followed by remote packaging and download of the installer. No review agent is reused.

## Alternatives considered

- Slash command: ordinary chat's command interaction is not mature enough for the primary entry point.
- Force the existing automatic trigger: it retains a token-budget suffix rather than the requested message count and creates normal-turn placeholders.
- Change the persistent last-N setting: that setting discards earlier context from requests instead of summarizing it.
- Rebuild the entire context pipeline: unnecessary; reuse the existing compression primitives without changing automatic dispatch.

## Acceptance criteria

- AC1 — A chat user can open the dialog from the tool menu, choose a nonnegative retention count, and optionally pin the action. The draft is not sent. (verification: renderer; owner: implementing agent)
- AC2 — The summarizer receives only messages before the exact retained suffix, including odd counts and zero; message records remain intact. (verification: unit and database; owner: implementing agent)
- AC3 — A successful summary is used by subsequent context construction, including repeated compression and a retention boundary moved behind an existing marker. (verification: database and unit; owner: implementing agent)
- AC4 — Empty history/prefix or an already-applied boundary reports no work; provider and empty-summary failures preserve the existing context and show an error. (verification: unit and renderer; owner: implementing agent)
- AC5 — Busy, paused, temporary/agent-session, fixed-window, disabled-context, and stale-path requests cannot commit; admitted writes participate in restore drain. (verification: manager and database; owner: implementing agent)
- AC6 — Existing automatic compaction and composer consumers retain their behavior; changed code passes scoped tests, lint, type checks, localization, and documentation gates, or names an environment limitation. (verification: focused checks; owner: implementing agent)
- AC7 — Every review round uses a newly created GPT-6 Astra agent; accepted findings are repaired until a fresh review explicitly releases the candidate. (verification: review record; owner: implementing agent)
- AC8 — The signed, signoff-bearing source revision is packaged on MyServer-Windows and the verified installer is downloaded locally. (verification: packaged artifact; owner: implementing agent)

## Risks

Summarization can omit details; original history and existing attachment access remain available. Large prefixes can be reduced by the existing compressor's input budgeting. Cross-window edits can invalidate a paid summary request; they reject its commit rather than overwriting newer state. The local environment does not authorize Computer Use, so visual/manual app acceptance is separate from component and packaging evidence.
