import { t } from 'i18next'
import { useCallback, useMemo, useRef } from 'react'

import { dataApiService } from '@data/DataApiService'
import { usePreference } from '@data/hooks/usePreference'
import { loggerService } from '@logger'
import { toast } from '@renderer/services/toast'
import type { Assistant } from '@renderer/types/assistant'
import type { ExecutionFinishEvent } from '@renderer/types/message'
import { type Topic, TopicType } from '@renderer/types/topic'
import { removeTrailingDoubleSpaces } from '@renderer/utils/markdown'
import {
  getAssistantRepliesForUser,
  isHighestPriorityAssistantReply,
  shouldHideOriginatingUserMessage
} from '@renderer/utils/message/assistantReplyAutomation'
import { mergeMessagesById } from '@renderer/utils/message/mergeMessagesById'
import { getTextFromParts, hasTranslationParts } from '@renderer/utils/message/partsHelpers'
import { translateText, UNKNOWN_LANG_CODE } from '@renderer/utils/translate'
import type { CherryUIMessage, MessageStatus } from '@shared/data/types/message'

const logger = loggerService.withContext('useAssistantReplyAutomation')

interface AssistantReplyAutomationParams {
  topic: Pick<Topic, 'id' | 'type'>
  messages: CherryUIMessage[]
  settings: Assistant['settings'] | undefined
  refresh: () => Promise<void>
}

export function useAssistantReplyAutomation({ topic, messages, settings, refresh }: AssistantReplyAutomationParams) {
  const [nativeLanguage] = usePreference('feature.translate.native_language')
  const latest = useRef({ messages, settings, nativeLanguage })
  latest.current = { messages, settings, nativeLanguage }
  const { terminalStatuses } = useMemo(
    () => ({ topicId: topic.id, terminalStatuses: new Map<string, MessageStatus>() }),
    [topic.id]
  )
  const isSession = topic.type === TopicType.Session

  return useCallback(
    async ({ message, isAbort, isError, userMessageId: executionUserId }: ExecutionFinishEvent) => {
      terminalStatuses.set(message.id, isError ? 'error' : isAbort ? 'paused' : 'success')
      const { messages: persistedMessages, settings } = latest.current
      const persistedMessage = persistedMessages.find((candidate) => candidate.id === message.id) ?? message
      const userMessageId = persistedMessage.metadata?.parentId ?? executionUserId
      if (!userMessageId) return

      const siblingReplies = getAssistantRepliesForUser(
        mergeMessagesById(persistedMessages, [persistedMessage]),
        userMessageId
      )
      let didMutateMessages = false

      if (
        !isError &&
        !isAbort &&
        (settings?.autoCopy || settings?.autoTranslate) &&
        isHighestPriorityAssistantReply(persistedMessage, siblingReplies, settings)
      ) {
        const persisted = await dataApiService.get(`/messages/${message.id}`)
        const parts = persisted.data.parts ?? message.parts
        const text = removeTrailingDoubleSpaces(getTextFromParts(parts).trimStart())
        if (text && settings.autoCopy) {
          try {
            await navigator.clipboard.writeText(text)
          } catch (error) {
            logger.error('failed to auto-copy successful assistant reply', error as Error, { messageId: message.id })
            toast.error(t('common.copy_failed'))
          }
        }

        const targetLanguage = latest.current.nativeLanguage
        if (
          text &&
          settings.autoTranslate &&
          targetLanguage &&
          targetLanguage !== UNKNOWN_LANG_CODE &&
          !hasTranslationParts(parts)
        ) {
          try {
            const translated = await translateText(text, targetLanguage)
            const refreshed = await dataApiService.get(`/messages/${message.id}`)
            const latestParts = refreshed.data.parts ?? []
            if (!hasTranslationParts(latestParts)) {
              await dataApiService.patch(`/messages/${message.id}`, {
                body: {
                  data: {
                    ...refreshed.data,
                    parts: [...latestParts, { type: 'data-translation', data: { content: translated, targetLanguage } }]
                  }
                }
              })
              didMutateMessages = true
            }
          } catch (error) {
            logger.error('failed to auto-translate successful assistant reply', error as Error, {
              messageId: message.id,
              targetLanguage
            })
          }
        }
      }

      if (
        latest.current.settings?.autoCleanupUserMessage &&
        !isSession &&
        shouldHideOriginatingUserMessage(siblingReplies, terminalStatuses)
      ) {
        const userMessage = await dataApiService.get(`/messages/${userMessageId}`)
        if (!userMessage.data.presentation?.hiddenInChat) {
          await dataApiService.patch(`/messages/${userMessageId}`, {
            body: {
              data: {
                ...userMessage.data,
                presentation: { ...userMessage.data.presentation, hiddenInChat: true }
              }
            }
          })
          didMutateMessages = true
        }
      }
      if (didMutateMessages) await refresh()
    },
    [isSession, refresh, terminalStatuses]
  )
}
