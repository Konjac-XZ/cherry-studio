import { isDeepStrictEqual } from 'node:util'

import { and, eq, isNull } from 'drizzle-orm'

import { messageTable } from '@data/db/schemas/message'
import { topicTable } from '@data/db/schemas/topic'
import type { DbOrTx } from '@data/db/types'
import type { Message } from '@shared/data/types/message'

export interface ManualChatCompactionCommitInput {
  topicId: string
  anchorMessageId: string
  assistantId: string | undefined
  expectedPath: Message[]
  boundaryId: string
  summary: string | null
}

/** MessageService's internal transaction helper; business callers use commitManualCompaction. */
export function commitManualChatCompactionTx(
  tx: DbOrTx,
  input: ManualChatCompactionCommitInput,
  readCurrentPath: () => Message[]
): boolean {
  const [topic] = tx
    .select({ activeNodeId: topicTable.activeNodeId, assistantId: topicTable.assistantId })
    .from(topicTable)
    .where(and(eq(topicTable.id, input.topicId), isNull(topicTable.deletedAt)))
    .limit(1)
    .all()
  if (!topic || topic.activeNodeId !== input.anchorMessageId || (topic.assistantId ?? undefined) !== input.assistantId)
    return false
  const currentPath = readCurrentPath()
  if (!isDeepStrictEqual(currentPath, input.expectedPath)) return false
  const boundaryIndex = currentPath.findIndex((message) => message.id === input.boundaryId)
  if (boundaryIndex < 0) return false

  for (const [index, message] of currentPath.entries()) {
    if (index < boundaryIndex) continue
    const stats = message.stats ? { ...message.stats } : null
    if (stats) delete stats.contextTokens
    // A deeper marker would hide the newly requested boundary; old usage anchors describe the old prompt.
    tx.update(messageTable)
      .set({
        compactionSummary: index === boundaryIndex ? input.summary : null,
        stats,
        updatedAt: messageTable.updatedAt
      })
      .where(eq(messageTable.id, message.id))
      .run()
  }
  return true
}
