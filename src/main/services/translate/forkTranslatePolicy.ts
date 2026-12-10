import { application } from '@application'
import { loggerService } from '@logger'
import { modelService } from '@main/data/services/ModelService'
import { buildCustomizedDictionary, translateGlossaryService } from '@main/data/services/TranslateGlossaryService'
import {
  createUniqueModelId,
  isUniqueModelId,
  parseUniqueModelId,
  type Model,
  type UniqueModelId
} from '@shared/data/types/model'
import type { TranslateLanguage, TranslateOperation } from '@shared/data/types/translate'
import type { ReasoningEffortOption } from '@shared/types/aiSdk'
import { isNonChatModel, isQwenMTModel } from '@shared/utils/model'

import {
  gateTranslateSamplingParameters,
  hasTranslateReasoningOverride,
  isSameTranslateLanguageFamily,
  translateCustomParametersToRecord
} from './translateRequestOptions'

const logger = loggerService.withContext('TranslateService')

interface ResolvedTranslateModel {
  uniqueModelId: UniqueModelId
  model: Model
}

interface ResolvedPayload {
  uniqueModelId: UniqueModelId
  content: string
  usesTemporaryPrompt: boolean
  reasoningEffort: ReasoningEffortOption
  customParameters: Record<string, unknown>
}

function resolveEligibleModel(value: string | null | undefined): ResolvedTranslateModel | undefined {
  if (!value || !isUniqueModelId(value)) return undefined
  const { providerId, modelId } = parseUniqueModelId(value)
  try {
    // ModelService also checks that the provider is available.
    const model = modelService.getByKey(providerId, modelId)
    if (!model || isNonChatModel(model)) return undefined
    return { uniqueModelId: createUniqueModelId(providerId, modelId), model }
  } catch {
    return undefined
  }
}

function resolveFirstEligibleModel(candidates: Array<string | null | undefined>): ResolvedTranslateModel | undefined {
  for (const candidate of candidates) {
    const resolved = resolveEligibleModel(candidate)
    if (resolved) return resolved
  }

  try {
    const fallback = modelService.list({ enabled: true }).find((model) => !isNonChatModel(model))
    if (fallback) {
      return {
        uniqueModelId: isUniqueModelId(fallback.id)
          ? fallback.id
          : createUniqueModelId(fallback.providerId, fallback.apiModelId ?? fallback.id),
        model: fallback
      }
    }
  } catch (error) {
    logger.warn('failed to resolve an available translate model fallback', { error })
  }
  return undefined
}

export function resolveTranslatePayload(
  text: string,
  targetLanguage: TranslateLanguage,
  operation: TranslateOperation = 'translate',
  frozenModelId?: UniqueModelId
): ResolvedPayload {
  const preferenceService = application.get('PreferenceService')
  const nativeLanguage = preferenceService.get('feature.translate.native_language')
  const towardNative = isSameTranslateLanguageFamily(targetLanguage.langCode, nativeLanguage)
  const direction = towardNative ? 'other_to_native' : 'native_to_other'
  const globalTranslateId = preferenceService.get('feature.translate.model_id')

  const resolved = frozenModelId
    ? resolveEligibleModel(frozenModelId)
    : operation === 'polish'
      ? resolveFirstEligibleModel([
          preferenceService.get('feature.translate.model.polish_id'),
          preferenceService.get('feature.translate.model.polish_global_id'),
          globalTranslateId
        ])
      : resolveFirstEligibleModel([
          preferenceService.get(`feature.translate.model.${direction}_follows_global`)
            ? undefined
            : preferenceService.get(`feature.translate.model.${direction}_id`),
          globalTranslateId
        ])

  if (!resolved) throw new Error('translate.error.not_configured')

  const prompt = preferenceService.get(
    operation === 'polish' ? 'feature.translate.prompt.polish' : `feature.translate.prompt.${direction}`
  )
  const usePromptTemplate = operation !== 'translate' || !isQwenMTModel(resolved.model)
  const temporaryPrompt = preferenceService.get('feature.translate.prompt.temporary')
  const customizedDictionary = prompt.includes('{{customized_dictionary}}')
    ? buildCustomizedDictionary(
        translateGlossaryService.list({ targetLanguage: targetLanguage.langCode, enabled: true }),
        text
      )
    : ''
  const replacements: Record<string, string> = {
    '{{target_language}}': targetLanguage.value,
    '{{text}}': text,
    '{{customized_dictionary}}': customizedDictionary,
    '{{temporary_prompt}}': temporaryPrompt
  }
  const content = usePromptTemplate
    ? prompt.replaceAll(
        /{{target_language}}|{{text}}|{{customized_dictionary}}|{{temporary_prompt}}/g,
        (placeholder) => replacements[placeholder]
      )
    : text

  const parameters = preferenceService.get(
    operation === 'polish'
      ? 'feature.translate.request.polish_custom_parameters'
      : 'feature.translate.request.custom_parameters'
  )
  const autoDisableReasoning = preferenceService.get(
    operation === 'polish'
      ? 'feature.translate.reasoning.polish_auto_disable'
      : 'feature.translate.reasoning.translate_auto_disable'
  )
  const hasReasoningOverride = hasTranslateReasoningOverride(parameters)
  const reasoningEffort = hasReasoningOverride ? 'default' : autoDisableReasoning ? 'none' : 'default'

  logger.debug('resolved translate reasoning effort', {
    operation,
    providerId: resolved.model.providerId,
    modelId: resolved.model.id,
    apiModelId: resolved.model.apiModelId ?? null,
    selectableEfforts: resolved.model.reasoning?.selectableEfforts ?? [],
    autoDisableReasoning,
    hasReasoningOverride,
    reasoningEffort
  })

  return {
    uniqueModelId: resolved.uniqueModelId,
    content,
    usesTemporaryPrompt: usePromptTemplate && temporaryPrompt.length > 0 && prompt.includes('{{temporary_prompt}}'),
    customParameters: gateTranslateSamplingParameters(
      translateCustomParametersToRecord(parameters),
      resolved.model,
      reasoningEffort
    ),
    reasoningEffort
  }
}
