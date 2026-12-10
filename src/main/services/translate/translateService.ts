import { application } from '@application'
import { loggerService } from '@logger'
import { translateLanguageService } from '@main/data/services/TranslateLanguageService'
import { isTranslateLangCode, type TranslateLangCode } from '@shared/data/preference/preferenceTypes'
import type { InputFor, OutputFor } from '@shared/ipc/types'

import { WebContentsListener } from '../../ai/streamManager'
import { prepareTranslateListeners } from './forkTranslateListeners'
import { resolveTranslatePayload } from './forkTranslatePolicy'

const logger = loggerService.withContext('TranslateService')
const TRANSLATE_STREAM_PREFIX = 'translate:'

function resolveTargetLanguage(targetLangCode: TranslateLangCode) {
  if (!isTranslateLangCode(targetLangCode) || targetLangCode === 'unknown') {
    throw new Error(`Invalid target language: ${targetLangCode}`)
  }
  return translateLanguageService.getByLangCode(targetLangCode)
}

class TranslateService {
  plan(req: InputFor<'translate.plan'>): OutputFor<'translate.plan'> {
    const targetLanguage = resolveTargetLanguage(req.targetLangCode)
    const { uniqueModelId, usesTemporaryPrompt } = resolveTranslatePayload('', targetLanguage, req.operation)
    return { modelId: uniqueModelId, usesTemporaryPrompt }
  }

  open(sender: Electron.WebContents, req: InputFor<'translate.open'>): OutputFor<'translate.open'> {
    if (!req.streamId.startsWith(TRANSLATE_STREAM_PREFIX)) {
      throw new Error(`streamId must be prefixed '${TRANSLATE_STREAM_PREFIX}' (got '${req.streamId}')`)
    }
    const targetLanguage = resolveTargetLanguage(req.targetLangCode)
    const operation = req.operation ?? 'translate'
    const { uniqueModelId, content, reasoningEffort, customParameters } = resolveTranslatePayload(
      req.text,
      targetLanguage,
      operation,
      req.modelId
    )

    const wcListener = new WebContentsListener(sender, req.streamId)
    const { listeners, traceTopicId, traceId, turnTrace } = prepareTranslateListeners(
      req,
      operation,
      uniqueModelId,
      wcListener
    )
    const hasCustomParameters = Object.keys(customParameters).length > 0
    try {
      application.get('AiStreamManager').streamPrompt({
        streamId: req.streamId,
        ...(traceTopicId && { traceTopicId, rootSpan: turnTrace?.rootSpan }),
        uniqueModelId,
        utilityTask: true,
        prompt: content,
        listener: listeners,
        reasoningEffort,
        ...(hasCustomParameters && { callOverrides: { customParameters } })
      })
    } catch (error) {
      turnTrace?.end('error', error instanceof Error ? error : new Error(String(error)))
      throw error
    }

    logger.debug('translate stream opened', {
      streamId: req.streamId,
      uniqueModelId,
      operation,
      messageId: req.messageId ?? null,
      reasoningEffort,
      hasCustomParameters
    })
    return { streamId: req.streamId, ...(traceId && { traceId }) }
  }
}

export const translateService = new TranslateService()
