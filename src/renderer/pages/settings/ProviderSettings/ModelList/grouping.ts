import { sortBy } from 'es-toolkit/compat'
import type { TFunction } from 'i18next'

import { type Model, parseUniqueModelId } from '@shared/data/types/model'
import { deriveModelGroupName } from '@shared/utils/model'

export type ModelGroups = Record<string, Model[]>

export const UNGROUPED_MODEL_GROUP_KEY = '__ungrouped__'

function normalizeModelGroupName(group: string | null | undefined, fallback?: string): string {
  const normalizedGroup = group?.trim()
  if (normalizedGroup && normalizedGroup.toLowerCase() !== 'undefined') {
    return normalizedGroup
  }

  const normalizedFallback = fallback?.trim()
  if (normalizedFallback && normalizedFallback.toLowerCase() !== 'undefined') {
    return normalizedFallback
  }

  return UNGROUPED_MODEL_GROUP_KEY
}

export function getModelGroupLabel(groupName: string, t: TFunction): string {
  return groupName === UNGROUPED_MODEL_GROUP_KEY ? t('models.group.ungrouped') : groupName
}

export function groupModelsForSyncPreview(models: Model[], preserveSearchOrder: boolean): ModelGroups {
  const grouped = new Map<string, Model[]>()
  for (const model of models) {
    const inferredGroup = deriveModelGroupName(model.apiModelId ?? parseUniqueModelId(model.id).modelId)
    const storedGroup = model.group?.trim()
    const isLegacyProviderGroup =
      inferredGroup !== undefined &&
      storedGroup !== model.providerId &&
      storedGroup?.toLowerCase() === model.providerId.toLowerCase()
    const preferredGroup = isLegacyProviderGroup ? inferredGroup : model.group
    const fallbackGroup = isLegacyProviderGroup ? model.group : inferredGroup
    const groupName = normalizeModelGroupName(preferredGroup, fallbackGroup ?? model.providerId)
    const bucket = grouped.get(groupName)
    if (bucket) {
      bucket.push(model)
    } else {
      grouped.set(groupName, [model])
    }
  }

  const entries = [...grouped]
  return Object.fromEntries(preserveSearchOrder ? entries : sortBy(entries, [0]))
}
