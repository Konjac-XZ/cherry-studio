import {
  ManualChatCompactionRequestSchema,
  ManualChatCompactionResultSchema,
  RestoreChatContextRequestSchema
} from '../../ai/manualChatCompaction'
import { defineRoute } from '../define'

export const chatContextRequestSchemas = {
  'ai.chat.compact': defineRoute({
    input: ManualChatCompactionRequestSchema,
    output: ManualChatCompactionResultSchema
  }),
  'ai.chat.restore_context': defineRoute({
    input: RestoreChatContextRequestSchema,
    output: ManualChatCompactionResultSchema
  })
}
