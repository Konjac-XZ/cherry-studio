import type { Model } from '@shared/data/types/model'
import { ENDPOINT_TYPE } from '@shared/data/types/model'
import {
  isEmbeddingModel,
  isGenerateAudioModel,
  isGenerateImageModel,
  isGenerateVideoModel,
  isNonChatModel,
  isRerankModel,
  isSpeechToTextModel
} from '@shared/utils/model'

import { filterProviderSettingModelsByKeywords, getDuplicateProviderSettingModelNames } from './utils'

// The manage/pull drawer filters by model TYPE (primary purpose), not by the
// overlapping capability flags. Order mirrors the drawer's tab row.
export const MODEL_LIST_CAPABILITY_FILTERS = [
  'all',
  'text',
  'image',
  'embedding',
  'audio',
  'video',
  'rerank',
  'speech',
  'transcription'
] as const

export type ModelListCapabilityFilter = (typeof MODEL_LIST_CAPABILITY_FILTERS)[number]
export type ModelListFilter = ModelListCapabilityFilter | 'failed'
export type ModelListCapabilityCounts = Record<ModelListCapabilityFilter, number>

export type ModelListDerivedState = {
  filteredModels: Model[]
  capabilityOptions: readonly ModelListCapabilityFilter[]
  capabilityModelCounts: ModelListCapabilityCounts
  failedModelCount: number
  duplicateModelNames: Set<string>
  modelCount: number
  hasVisibleModels: boolean
  hasNoModels: boolean
}

type CalculateModelListDerivedStateInput = {
  models: Model[]
  searchText: string
  selectedFilter: ModelListFilter
  failedModelIds: ReadonlySet<string>
}

// Text-to-speech is the only audio-output sub-kind we can single out from
// generic audio generation today (the `AUDIO_GENERATION` capability backs
// both); the dedicated endpoint is the distinguishing signal.
const isTextToSpeechModel = (model: Model): boolean =>
  model.endpointTypes?.includes(ENDPOINT_TYPE.OPENAI_TEXT_TO_SPEECH) ?? false

export const matchesCapabilityFilter = (model: Model, selectedCapabilityFilter: ModelListCapabilityFilter): boolean => {
  switch (selectedCapabilityFilter) {
    case 'text':
      return !isNonChatModel(model)
    case 'image':
      return isGenerateImageModel(model)
    case 'embedding':
      return isEmbeddingModel(model)
    case 'audio':
      // "Generate audio", excluding text-to-speech (which has its own tab).
      return isGenerateAudioModel(model) && !isTextToSpeechModel(model)
    case 'video':
      return isGenerateVideoModel(model)
    case 'rerank':
      return isRerankModel(model)
    case 'speech':
      return isTextToSpeechModel(model)
    case 'transcription':
      return isSpeechToTextModel(model)
    default:
      return true
  }
}

export const applyModelFilters = (
  models: Model[],
  searchText: string,
  selectedCapabilityFilter: ModelListCapabilityFilter
): Model[] => {
  const searchedModels = searchText ? filterProviderSettingModelsByKeywords(searchText, models) : models
  if (selectedCapabilityFilter === 'all') {
    return searchedModels
  }

  return searchedModels.filter((model) => matchesCapabilityFilter(model, selectedCapabilityFilter))
}

export const getCapabilityModelCounts = (models: Model[]): ModelListCapabilityCounts => {
  const counts = Object.fromEntries(
    MODEL_LIST_CAPABILITY_FILTERS.map((filter) => [filter, 0])
  ) as ModelListCapabilityCounts
  counts.all = models.length

  for (const model of models) {
    for (const filter of MODEL_LIST_CAPABILITY_FILTERS) {
      if (filter !== 'all' && matchesCapabilityFilter(model, filter)) {
        counts[filter] += 1
      }
    }
  }

  return counts
}

export const calculateModelListDerivedState = ({
  models,
  searchText,
  selectedFilter,
  failedModelIds
}: CalculateModelListDerivedStateInput): ModelListDerivedState => {
  const searchedModels = applyModelFilters(models, searchText, 'all')
  const capabilityFilteredModels =
    selectedFilter === 'failed' ? searchedModels : applyModelFilters(searchedModels, '', selectedFilter)
  const filteredModels =
    selectedFilter === 'failed'
      ? capabilityFilteredModels.filter((model) => failedModelIds.has(model.id))
      : capabilityFilteredModels

  return {
    filteredModels,
    capabilityOptions: MODEL_LIST_CAPABILITY_FILTERS,
    capabilityModelCounts: getCapabilityModelCounts(searchedModels),
    failedModelCount: searchedModels.filter((model) => failedModelIds.has(model.id)).length,
    duplicateModelNames: getDuplicateProviderSettingModelNames(models),
    modelCount: filteredModels.length,
    hasVisibleModels: filteredModels.length > 0,
    hasNoModels: models.length === 0
  }
}
