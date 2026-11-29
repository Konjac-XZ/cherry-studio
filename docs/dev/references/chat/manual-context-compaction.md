---
description: Manually summarize older chat messages while retaining an exact recent-message suffix
sources:
  - src/renderer/components/composer/variants/chat/useManualChatCompaction.tsx
  - src/main/ai/streamManager/context/manualChatCompaction.ts
  - src/main/data/services/manualChatCompaction.ts
  - src/main/data/services/MessageService.ts
  - src/shared/ipc/schemas/chatContext.ts
  - src/renderer/components/chat/messages/frame/MessageCompactionBoundary.tsx
  - src/renderer/utils/message/visibleCompactionBoundary.ts
---

# Manual Context Compaction

English | [中文](manual-context-compaction.zh.md)

## Keep recent messages and summarize the rest

In a saved chat, open the input box's **+** tool menu and choose **Compact context**. Enter how many recent messages to keep, then select **Compact**. The same action can be pinned through toolbar customization.

The count defaults to four and counts individual messages, not user/assistant exchanges. For example, keeping three in a six-message branch sends only the first three to the summarizer. Entering zero summarizes all messages. Only the current branch after its latest clear-context marker participates. Original messages remain in chat history; the input draft is not submitted and no normal assistant answer is generated.

After success, later chat requests use the durable summary followed by the retained messages verbatim. A larger retention count can restore raw messages previously covered by a summary. If the count covers the entire branch, existing summaries are removed from its context view without calling a model. The result reports zero summarized messages and the number restored. An already-applied boundary or a branch with nothing to summarize reports no new work.

## Inspect a summary or restore original context

The message stream shows an **Earlier context compacted** divider after the last summarized message on the current branch. Select its information button to open the context summary. The summary is selectable plain text with internal scrolling for long content. Automatic and manual compaction share this display; superseded summaries and summaries on sibling replies do not create extra dividers. Loading older history reveals the divider with its boundary message. When the covered prefix contains only hidden messages, the divider appears before the first retained message (after the clear-context marker, if present).

If the compaction divider and the fixed recent-message window both begin before the first visible message, the same divider shows the summary action and the window limit.

Choose **Restore** in the **Compact context** dialog to remove all summaries after the current branch's latest clear-context marker and use the original messages again. No retention count or model selection is required. Messages outside the current path and automatic compression settings are unchanged. Summary markers on shared ancestors are cleared for branches sharing those ancestors; the next request can compact again if it reaches the automatic threshold. Restoration also works while context management is off or a fixed message window is set. It requires the topic to have no generation or other unsettled work.

## Availability and failures

Manual compaction works below the automatic threshold and when automatic compression is off. Context management must be enabled, and a fixed recent-message limit must be cleared first: that mode sends only raw last-N messages and does not consume summaries. The selected compression model is used; an unset selection follows the current chat model. A known context window is required to budget the summary request.

Wait for generation, tool approval, or other unsettled work to finish before compacting. Temporary chats and Agent Sessions do not use this command; Agent Sessions retain their runtime's own compaction behavior. The dialog shows progress, completion, no work, or an error. Provider failure or an empty summary leaves the existing context unchanged. Changing the conversation during summarization prevents a stale result from being committed; reopen the dialog to retry against the new branch.

## Command and persistence ownership

The Renderer calls `ai.chat.compact` with `topicId`, `anchorMessageId`, `modelId`, and `keepMessages`. The Main handler delegates to `AiStreamManager.compactChatContext`, which uses the existing topic dispatch lock and includes admitted operations in backup-restore pause/drain. Shutdown cancels model requests, waits for them to settle, and prevents canceled results from being committed.

The standalone context module reuses the existing message conversion and summarizer. It calls `MessageService.commitManualCompaction`, the message owner's atomic write entry point. The owner supplies the transaction and path reader to an internal helper, which compares the complete source path and active topic identity, writes `compactionSummary` on the requested boundary, removes conflicting later markers, and clears old prompt-usage anchors. The owner publishes the committed message projection changes. It does not delete message records or change automatic-compaction settings. Subsequent persistent context construction consumes the same boundary representation as automatic compaction.

Restoration calls `ai.chat.restore_context` with only the topic and active node. It shares compaction admission and the MessageService atomic write entry, without calling a summary model.
