import { isDeepStrictEqual } from 'node:util'

import { eq } from 'drizzle-orm'

import { application } from '@application'
import { notifyDataApiDataChange } from '@data/dataApiDataChange'
import { messageTable } from '@data/db/schemas/message'
import type { Message } from '@shared/data/types/message'

import { messageService } from './MessageService'
import { topicService } from './TopicService'

/** Reject edits/navigation that occurred while the summary request was running. */
export function commitManualChatCompaction(input: {
  topicId: string
  anchorMessageId: string
  assistantId: string | undefined
  expectedPath: Message[]
  boundaryId: string
  summary: string | null
}): boolean {
  const committed = application.get('DbService').withWriteTx((tx) => {
    const topic = topicService.getById(input.topicId)
    if (topic.activeNodeId !== input.anchorMessageId || topic.assistantId !== input.assistantId) return false
    const currentPath = messageService.getPathToNode(input.anchorMessageId)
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
  })
  if (committed) {
    notifyDataApiDataChange([
      { endpoint: '/topics/:topicId/messages', kind: 'projection', routeParams: { topicId: input.topicId } },
      { endpoint: '/messages/:id', entityIds: input.expectedPath.map((message) => message.id) }
    ])
  }
  return committed
}
