import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { createUniqueModelId, type Model } from '@shared/data/types/model'

import { useChatMentionedModels } from '../useChatMentionedModels'

const makeModel = (name: string): Model => ({
  id: createUniqueModelId('provider', name),
  providerId: 'provider',
  name,
  capabilities: [],
  supportsStreaming: true,
  isEnabled: true,
  isHidden: false
})

const runtimeModel = makeModel('default')
const historyModel = makeModel('history')
const mentionedModel = makeModel('mentioned')
const otherMentionedModel = makeModel('other-mentioned')

function renderSelector(props: Partial<Parameters<typeof useChatMentionedModels>[0]> = {}) {
  const initialProps = {
    enabled: true,
    runtimeModel,
    runtimeModelPending: false,
    selectedAssistantId: 'assistant',
    topicId: 'topic',
    onModelSelect: vi.fn(),
    ...props
  }
  const hook = renderHook(
    (options) => {
      const [mentionedModels, setMentionedModels] = useState<Model[]>([])
      return useChatMentionedModels({ ...options, mentionedModels, setMentionedModels })
    },
    { initialProps }
  )
  return { ...hook, update: (next: Partial<typeof initialProps>) => hook.rerender({ ...initialProps, ...next }) }
}

describe('useChatMentionedModels', () => {
  it('restores the stored models in selection order even when the topic used a different model', () => {
    const { result, update } = renderSelector({
      persistedModelIds: [otherMentionedModel.id, mentionedModel.id],
      availableModels: [mentionedModel, otherMentionedModel],
      topicLastModelPending: true
    })
    expect(result.current.mentionedModelSelectorValue).toEqual([otherMentionedModel, mentionedModel])

    update({ topicLastModelPending: false, topicLastModel: historyModel })
    expect(result.current.mentionedModelSelectorValue).toEqual([otherMentionedModel, mentionedModel])
  })

  it('falls back to the topic model once all stored models are confirmed unavailable', () => {
    const onPersistModelIds = vi.fn()
    const { result, update } = renderSelector({
      persistedModelIds: [mentionedModel.id],
      availableModels: [],
      availableModelsPending: true,
      topicLastModel: historyModel,
      onPersistModelIds
    })
    expect(onPersistModelIds).not.toHaveBeenCalled()

    update({ availableModelsPending: false })
    expect(result.current.mentionedModelSelectorValue).toEqual([historyModel])
    expect(onPersistModelIds).toHaveBeenCalledExactlyOnceWith([])
  })

  it('honors a model chosen while history is loading and restores each topic when switching back', () => {
    const { result, update } = renderSelector({ topicLastModelPending: true })
    act(() => result.current.handleMentionedModelsSelect([mentionedModel]))
    update({ topicLastModelPending: false, topicLastModel: historyModel })
    expect(result.current.mentionedModelSelectorValue).toEqual([mentionedModel])

    update({ topicId: 'another-topic', topicLastModelPending: false })
    expect(result.current.mentionedModelSelectorValue).toEqual([runtimeModel])

    update({ topicLastModelPending: false, topicLastModel: mentionedModel })
    expect(result.current.mentionedModelSelectorValue).toEqual([mentionedModel])
  })
})
