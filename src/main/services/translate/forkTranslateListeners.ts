import { randomBytes } from 'node:crypto'

import { application } from '@application'
import { startAiChildTurnSpan } from '@main/ai/observability'
import { parseUniqueModelId, type UniqueModelId } from '@shared/data/types/model'
import type { TranslateOperation } from '@shared/data/types/translate'
import type { InputFor } from '@shared/ipc/types'

import {
  PersistenceListener,
  type StreamListener,
  TraceFlushListener,
  TranslationBackend,
  type WebContentsListener
} from '../../ai/streamManager'

export function prepareTranslateListeners(
  req: InputFor<'translate.open'>,
  operation: TranslateOperation,
  uniqueModelId: UniqueModelId,
  wcListener: WebContentsListener
) {
  const traceTopicId = application.get('PreferenceService').get('app.developer_mode.enabled')
    ? req.traceTopicId
    : undefined
  const traceId = traceTopicId ? (req.traceId ?? randomBytes(16).toString('hex')) : undefined
  const turnTrace =
    traceId && traceTopicId
      ? startAiChildTurnSpan(
          'ai.turn',
          {
            attributes: {
              'cs.topic_id': traceTopicId,
              'cs.trigger': 'translate',
              'cs.model_id': uniqueModelId,
              'cs.role': 'assistant',
              'cs.translate.operation': operation,
              'cs.stream_id': req.streamId
            }
          },
          { topicId: traceTopicId, modelName: parseUniqueModelId(uniqueModelId).modelId },
          traceId
        )
      : undefined

  const listeners: StreamListener[] = []
  // The renderer must hear persistence failures before it treats the stream as successful.
  if (req.messageId) {
    listeners.push(
      new PersistenceListener({
        topicId: req.streamId,
        backend: new TranslationBackend({
          messageId: req.messageId,
          targetLanguage: req.targetLangCode,
          sourceLanguage: req.sourceLangCode
        }),
        onPersistFailed: (error) => wcListener.onError({ error, status: 'error', isTopicDone: true })
      })
    )
  }
  if (traceTopicId) listeners.push(new TraceFlushListener(traceTopicId))
  listeners.push(wcListener)

  return { listeners, traceTopicId, traceId, turnTrace }
}
