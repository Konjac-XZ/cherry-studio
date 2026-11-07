import { describe, expect, it } from 'vitest'

import { chatContextRequestSchemas } from '../chatContext'

describe('ai.chat.compact request', () => {
  const schema = chatContextRequestSchemas['ai.chat.compact'].input
  const request = { topicId: 'topic', anchorMessageId: 'last', modelId: 'p::m', keepMessages: 0 }
  it('accepts zero and odd message counts without silently rounding them', () => {
    expect(schema.parse(request).keepMessages).toBe(0)
    expect(schema.parse({ ...request, keepMessages: 3 }).keepMessages).toBe(3)
  })
  it.each([-1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1, '4', null])(
    'rejects an invalid retention count: %s',
    (keepMessages) => {
      expect(schema.safeParse({ ...request, keepMessages }).success).toBe(false)
    }
  )
})
