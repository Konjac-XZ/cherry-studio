import { ManualChatCompactionRequestSchema, ManualChatCompactionResultSchema } from '../../ai/manualChatCompaction'
import { defineRoute } from '../define'

export const chatContextRequestSchemas = {
  'ai.chat.compact': defineRoute({ input: ManualChatCompactionRequestSchema, output: ManualChatCompactionResultSchema })
}
