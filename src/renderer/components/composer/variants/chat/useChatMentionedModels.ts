import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'

import type { Model, UniqueModelId } from '@shared/data/types/model'

interface UseMentionedModelSelectorParams {
  /** Whether the mentioned-model selector UI is in use (chat home / placement). */
  enabled: boolean | undefined
  runtimeModel: Model | undefined
  runtimeModelPending: boolean
  /** Model last used in this topic; seeds the selector when the topic is opened. */
  topicLastModel?: Model
  topicLastModelPending?: boolean
  selectedAssistantId: string | null
  topicId: string
  mentionedModels: Model[]
  setMentionedModels: (models: Model[]) => void
  persistedModelIds?: UniqueModelId[]
  availableModels?: readonly Model[]
  availableModelsPending?: boolean
  onPersistModelIds?: (modelIds: UniqueModelId[]) => void | Promise<unknown>
  preserveExplicitSelectionOnRuntimeChange?: boolean
  /** Applies a single model to the assistant (the composer's `handleModelSelect`). */
  onModelSelect: (model: Model | undefined) => void | Promise<unknown>
}

interface UseMentionedModelSelectorResult {
  mentionedModelSelectorValue: Model[]
  mentionedModelMultiSelectMode: boolean
  handleMentionedModelsSelect: (models: Model[]) => void
  handleMentionedModelMultiSelectModeChange: (enabled: boolean) => void
  handleMentionedModelSelectorRestore: () => void
  restoreMentionedModelDraft: (models: Model[], multiSelectMode: boolean) => void
  restoreMentionedModelSelection: (selectorModels: Model[], mentionedModels: Model[], multiSelectMode: boolean) => void
}

const haveSameModelIds = (left: readonly Model[], right: readonly Model[]): boolean =>
  left.length === right.length && left.every((model, index) => model.id === right[index]?.id)

/**
 * Owns the chat composer's mentioned-model multi-select machinery: the selector value,
 * the multi-select toggle, and the (re)initialization that syncs it to the active
 * topic/assistant/model. Extracted verbatim from ChatComposer — chat-only.
 */
export function useChatMentionedModels({
  enabled,
  runtimeModel,
  runtimeModelPending,
  topicLastModel,
  topicLastModelPending = false,
  selectedAssistantId,
  topicId,
  mentionedModels,
  setMentionedModels,
  persistedModelIds = [],
  availableModels = [],
  availableModelsPending = false,
  onPersistModelIds,
  preserveExplicitSelectionOnRuntimeChange,
  onModelSelect
}: UseMentionedModelSelectorParams): UseMentionedModelSelectorResult {
  const [mentionedModelMultiSelectMode, setMentionedModelMultiSelectMode] = useState(false)
  const [mentionedModelSelectorValue, setMentionedModelSelectorValue] = useState<Model[]>([])
  const mentionedModelSelectorInitKeyRef = useRef<string | null>(null)
  const mentionedModelMultiSelectModeRef = useRef(mentionedModelMultiSelectMode)
  const mentionedModelSelectorValueRef = useRef(mentionedModelSelectorValue)
  const mentionedModelsRef = useRef(mentionedModels)
  const explicitSelectionScopeRef = useRef<string | null>(null)
  const selectorScopeKeyRef = useRef<string | null>(null)
  const persistedResolutionKeyRef = useRef<string | null>(null)
  mentionedModelMultiSelectModeRef.current = mentionedModelMultiSelectMode
  mentionedModelSelectorValueRef.current = mentionedModelSelectorValue
  mentionedModelsRef.current = mentionedModels

  const persistModels = useCallback(
    (models: readonly Model[]) => {
      if (!onPersistModelIds || !selectedAssistantId) return
      void onPersistModelIds(Array.from(new Set(models.map((model) => model.id))))
    },
    [onPersistModelIds, selectedAssistantId]
  )

  const initializeMentionedModelSelector = useEffectEvent(
    (
      isInitialSelection: boolean,
      preserveExplicitSelection: boolean,
      selectedModel?: Model,
      ownsPendingSelection = false
    ) => {
      // A pending-history edit owns the whole selector, including mode and an empty value.
      if (ownsPendingSelection) return
      const currentMentionedModels = mentionedModelsRef.current
      const keepCurrentSelection = preserveExplicitSelection && currentMentionedModels.length > 0
      setMentionedModelSelectorValue(
        keepCurrentSelection || (isInitialSelection && currentMentionedModels.length > 1)
          ? currentMentionedModels
          : selectedModel
            ? [selectedModel]
            : []
      )
      setMentionedModelMultiSelectMode(false)

      if (!isInitialSelection && currentMentionedModels.length > 0 && !keepCurrentSelection) {
        setMentionedModels([])
      }
    }
  )

  useEffect(() => {
    if (!enabled) {
      mentionedModelSelectorInitKeyRef.current = null
      selectorScopeKeyRef.current = null
      persistedResolutionKeyRef.current = null
      explicitSelectionScopeRef.current = null
      setMentionedModelSelectorValue((currentModels) => (currentModels.length === 0 ? currentModels : []))
      setMentionedModelMultiSelectMode((currentEnabled) => (currentEnabled ? false : currentEnabled))
      return
    }

    if (!runtimeModel && runtimeModelPending) {
      return
    }

    if (selectedAssistantId && persistedModelIds.length > 0 && availableModelsPending) {
      return
    }

    const selectorScopeKey = `${topicId}:${selectedAssistantId ?? 'no-assistant'}`
    const isNewSelectorScope = selectorScopeKeyRef.current !== selectorScopeKey
    const ownsPendingSelection = isNewSelectorScope && explicitSelectionScopeRef.current === selectorScopeKey
    const availableModelsById =
      persistedModelIds.length > 0 ? new Map(availableModels.map((model) => [model.id, model])) : null
    const resolvedPersistedModels = persistedModelIds.flatMap((id) => {
      const model = availableModelsById?.get(id)
      return model ? [model] : []
    })
    const resolvedPersistedIds = resolvedPersistedModels.map((model) => model.id)
    const persistedResolutionKey = `${selectorScopeKey}:${persistedModelIds.join(',')}=>${resolvedPersistedIds.join(',')}`
    if (isNewSelectorScope && topicLastModelPending && (!resolvedPersistedModels.length || ownsPendingSelection)) return

    const initializationKey = `${selectorScopeKey}:${runtimeModel?.id ?? 'no-model'}`
    if (isNewSelectorScope) explicitSelectionScopeRef.current = null
    if (ownsPendingSelection) persistedResolutionKeyRef.current = persistedResolutionKey
    if (selectedAssistantId && resolvedPersistedModels.length > 0 && !ownsPendingSelection) {
      if (persistedResolutionKeyRef.current !== persistedResolutionKey) {
        persistedResolutionKeyRef.current = persistedResolutionKey
        if (!haveSameModelIds(mentionedModelsRef.current, resolvedPersistedModels)) {
          setMentionedModels(resolvedPersistedModels)
        }
        setMentionedModelSelectorValue(resolvedPersistedModels)
        if (isNewSelectorScope) setMentionedModelMultiSelectMode(false)
        if (resolvedPersistedIds.length !== persistedModelIds.length) void onPersistModelIds?.(resolvedPersistedIds)
      }
      selectorScopeKeyRef.current = selectorScopeKey
      mentionedModelSelectorInitKeyRef.current = initializationKey
      return
    }

    if (selectedAssistantId && !ownsPendingSelection && persistedResolutionKeyRef.current !== persistedResolutionKey) {
      persistedResolutionKeyRef.current = persistedResolutionKey
      if (persistedModelIds.length > 0) void onPersistModelIds?.([])
    }
    if (mentionedModelSelectorInitKeyRef.current === initializationKey) return

    const isInitialSelection = mentionedModelSelectorInitKeyRef.current === null
    const seedModel = isNewSelectorScope ? (topicLastModel ?? runtimeModel) : runtimeModel
    mentionedModelSelectorInitKeyRef.current = initializationKey
    selectorScopeKeyRef.current = selectorScopeKey
    initializeMentionedModelSelector(
      isInitialSelection,
      Boolean(preserveExplicitSelectionOnRuntimeChange && !isNewSelectorScope),
      seedModel,
      ownsPendingSelection
    )
  }, [
    runtimeModel,
    runtimeModelPending,
    topicLastModel,
    topicLastModelPending,
    selectedAssistantId,
    topicId,
    enabled,
    preserveExplicitSelectionOnRuntimeChange,
    persistedModelIds,
    availableModels,
    availableModelsPending,
    onPersistModelIds,
    setMentionedModels
  ])

  const handleMentionedModelsSelect = useCallback(
    (nextModels: Model[]) => {
      explicitSelectionScopeRef.current = `${topicId}:${selectedAssistantId ?? 'no-assistant'}`
      setMentionedModelSelectorValue(nextModels)
      if (mentionedModelMultiSelectModeRef.current) {
        setMentionedModels(nextModels)
        persistModels(nextModels)
        return
      }

      setMentionedModels(nextModels)
      const [nextModel] = nextModels
      if (nextModel) {
        void Promise.resolve(onModelSelect(nextModel)).then(() => persistModels([]))
      } else {
        persistModels([])
      }
    },
    [onModelSelect, persistModels, selectedAssistantId, setMentionedModels, topicId]
  )

  const handleMentionedModelMultiSelectModeChange = useCallback(
    (nextEnabled: boolean) => {
      explicitSelectionScopeRef.current = `${topicId}:${selectedAssistantId ?? 'no-assistant'}`
      mentionedModelMultiSelectModeRef.current = nextEnabled
      setMentionedModelMultiSelectMode(nextEnabled)

      if (nextEnabled) {
        return
      }

      const collapsedModels = mentionedModelSelectorValueRef.current.slice(0, 1)
      setMentionedModelSelectorValue(collapsedModels)
      setMentionedModels(collapsedModels)
      persistModels(collapsedModels)
    },
    [persistModels, selectedAssistantId, setMentionedModels, topicId]
  )

  const handleMentionedModelSelectorRestore = useCallback(() => {
    mentionedModelMultiSelectModeRef.current = false
    setMentionedModelMultiSelectMode(false)
    setMentionedModelSelectorValue(runtimeModel ? [runtimeModel] : [])
    setMentionedModels([])
    persistModels([])
  }, [persistModels, runtimeModel, setMentionedModels])

  const restoreMentionedModelSelection = useCallback(
    (selectorModels: Model[], restoredMentionedModels: Model[], multiSelectMode: boolean) => {
      mentionedModelsRef.current = restoredMentionedModels
      mentionedModelSelectorValueRef.current = selectorModels
      mentionedModelMultiSelectModeRef.current = multiSelectMode
      setMentionedModels(restoredMentionedModels)
      setMentionedModelSelectorValue(selectorModels)
      setMentionedModelMultiSelectMode(multiSelectMode)
    },
    [setMentionedModels]
  )

  const restoreMentionedModelDraft = useCallback(
    (models: Model[], multiSelectMode: boolean) => {
      explicitSelectionScopeRef.current = `${topicId}:${selectedAssistantId ?? 'no-assistant'}`
      restoreMentionedModelSelection(models, models, multiSelectMode)
    },
    [restoreMentionedModelSelection, topicId, selectedAssistantId]
  )

  return {
    mentionedModelSelectorValue,
    mentionedModelMultiSelectMode,
    handleMentionedModelsSelect,
    handleMentionedModelMultiSelectModeChange,
    handleMentionedModelSelectorRestore,
    restoreMentionedModelDraft,
    restoreMentionedModelSelection
  }
}
