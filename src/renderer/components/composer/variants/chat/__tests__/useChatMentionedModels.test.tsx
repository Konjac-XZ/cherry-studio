import { act, renderHook } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

import type { Model } from '@shared/data/types/model'

import { useChatMentionedModels } from '../useChatMentionedModels'

const runtimeModel = { id: 'provider::default' } as Model
const historyModel = { id: 'provider::history' } as Model
const mentionedModel = { id: 'provider::mentioned' } as Model
const otherMentionedModel = { id: 'provider::other-mentioned' } as Model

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
