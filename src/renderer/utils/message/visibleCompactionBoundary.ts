import type { ChatCompactionBoundary } from '@renderer/types/message'
import type { CherryUIMessage } from '@shared/data/types/message'
import { hasClearContextPart } from '@shared/data/types/uiParts'

import { isRenderableConversationMessage } from './messageProjection'

/** Position the effective summary after visible covered history, or before retained history. */
export function projectVisibleCompactionBoundary(messages: CherryUIMessage[]): {
  messages: CherryUIMessage[]
  boundary?: ChatCompactionBoundary
} {
  let boundary = -1
  let lastClear = -1
  for (const [index, message] of messages.entries()) {
    if (message.metadata?.isActiveBranch === false) continue
    if (hasClearContextPart(message.parts)) {
      lastClear = index
      boundary = -1
    } else if (message.metadata?.compactionSummary) boundary = index
  }
  const visible = messages.filter(isRenderableConversationMessage)
  if (boundary < 0) return { messages: visible }
  let displayBoundary = boundary
  while (
    displayBoundary > lastClear &&
    (!isRenderableConversationMessage(messages[displayBoundary]) ||
      messages[displayBoundary].metadata?.isActiveBranch === false)
  )
    displayBoundary--
  return {
    messages: visible,
    boundary: {
      afterMessageId: displayBoundary >= 0 ? messages[displayBoundary].id : undefined,
      summary: messages[boundary].metadata!.compactionSummary!
    }
  }
}
