import { application } from '@application'
import type { chatContextRequestSchemas } from '@shared/ipc/schemas/chatContext'
import type { IpcHandlersFor } from '@shared/ipc/types'

import { exposeAiError } from './exposeAiError'

export const chatContextHandlers: IpcHandlersFor<typeof chatContextRequestSchemas> = {
  'ai.chat.compact': (input) =>
    exposeAiError('ai.chat.compact', () => application.get('AiStreamManager').compactChatContext(input))
}
