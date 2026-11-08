import * as z from 'zod'

import { UniqueModelIdSchema } from '../data/types/model'

export const ManualChatCompactionRequestSchema = z.strictObject({
  topicId: z.string().min(1),
  anchorMessageId: z.string().min(1),
  modelId: UniqueModelIdSchema,
  keepMessages: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
})

export type ManualChatCompactionRequest = z.infer<typeof ManualChatCompactionRequestSchema>

export const RestoreChatContextRequestSchema = ManualChatCompactionRequestSchema.pick({
  topicId: true,
  anchorMessageId: true
})
export type RestoreChatContextRequest = z.infer<typeof RestoreChatContextRequestSchema>

export const ManualChatCompactionResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('done'), foldedMessages: z.number(), keptMessages: z.number() }),
  z.object({ status: z.literal('skipped') }),
  z.object({
    status: z.literal('blocked'),
    reason: z.enum([
      'busy',
      'paused',
      'unsupported',
      'context-disabled',
      'message-window',
      'changed',
      'model-unavailable'
    ])
  })
])

export type ManualChatCompactionResult = z.infer<typeof ManualChatCompactionResultSchema>
