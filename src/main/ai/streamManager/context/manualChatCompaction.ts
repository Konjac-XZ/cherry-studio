import { wrapLanguageModel } from 'ai'

import { resolveCompressionOutputTokens, summarizeModelMessages } from '@cherrystudio/ai-core'
import { assistantDataService } from '@data/services/AssistantService'
import { loggerService } from '@logger'
import { COMPACTION_INPUT_SAFETY_RATIO, COMPACTION_MIN_INPUT_BUDGET } from '@main/ai/constants'
import { resolveCompressionModel } from '@main/ai/contextBuild/resolveCompressionModel'
import { resolveContextSettings } from '@main/ai/contextBuild/resolveContextSettings'
import { resolveGlobalContextSettings } from '@main/ai/contextBuild/resolveRequestContextSettings'
import { toModelMessages } from '@main/ai/messages/messageRules'
import { messageService } from '@main/data/services/MessageService'
import { modelService } from '@main/data/services/ModelService'
import { topicService } from '@main/data/services/TopicService'
import type {
  ManualChatCompactionRequest,
  ManualChatCompactionResult,
  RestoreChatContextRequest
} from '@shared/ai/manualChatCompaction'
import { type CherryUIMessage, type MessageRole, toContentRole } from '@shared/data/types/message'
import { parseUniqueModelId } from '@shared/data/types/model'
import { hasClearContextPart } from '@shared/data/types/uiParts'

import { applyDeepestMarker } from './compaction'

const logger = loggerService.withContext('manualChatCompaction')

export async function restoreChatHistory(
  input: RestoreChatContextRequest,
  signal?: AbortSignal
): Promise<ManualChatCompactionResult> {
  signal?.throwIfAborted()
  const topic = topicService.getById(input.topicId)
  if (topic.activeNodeId !== input.anchorMessageId) return { status: 'blocked', reason: 'changed' }
  const path = messageService.getPathToNode(input.anchorMessageId)
  if (path.some((message) => message.topicId !== input.topicId)) return { status: 'blocked', reason: 'changed' }
  const lastClear = path.findLastIndex((message) => hasClearContextPart(message.data.parts))
  const history = path.slice(lastClear + 1).filter((message) => message.role !== 'root')
  if (!history.some((message) => message.compactionSummary)) return { status: 'skipped' }
  const restored = messageService.commitManualCompaction({
    ...input,
    assistantId: topic.assistantId,
    expectedPath: path,
    boundaryId: history[0].id,
    summary: null
  })
  return restored
    ? { status: 'done', foldedMessages: 0, keptMessages: history.length }
    : { status: 'blocked', reason: 'changed' }
}

export async function compactChatHistory(
  input: ManualChatCompactionRequest,
  signal?: AbortSignal
): Promise<ManualChatCompactionResult> {
  signal?.throwIfAborted()
  const topic = topicService.getById(input.topicId)
  if (topic.activeNodeId !== input.anchorMessageId) return { status: 'blocked', reason: 'changed' }
  const resolveSettings = () =>
    resolveContextSettings({
      globals: resolveGlobalContextSettings(),
      assistant: topic.assistantId
        ? assistantDataService.getById(topic.assistantId).settings.contextSettings
        : undefined
    })
  const settings = resolveSettings()
  if (!settings.enabled) return { status: 'blocked', reason: 'context-disabled' }
  if (settings.maxMessages != null) return { status: 'blocked', reason: 'message-window' }

  const path = messageService.getPathToNode(input.anchorMessageId)
  if (path.some((message) => message.topicId !== input.topicId)) return { status: 'blocked', reason: 'changed' }
  const lastClear = path.findLastIndex((message) => hasClearContextPart(message.data.parts))
  const history = path.slice(lastClear + 1).filter((message) => message.role !== 'root')
  const foldCount = history.length - input.keepMessages
  if (foldCount <= 0) {
    if (!history.some((message) => message.compactionSummary)) return { status: 'skipped' }
    const restored = messageService.commitManualCompaction({
      topicId: input.topicId,
      anchorMessageId: input.anchorMessageId,
      assistantId: topic.assistantId,
      expectedPath: path,
      boundaryId: history[0].id,
      summary: null
    })
    return restored
      ? { status: 'done', foldedMessages: 0, keptMessages: history.length }
      : { status: 'blocked', reason: 'changed' }
  }

  const prefix = history.slice(0, foldCount)
  const boundary = prefix.at(-1)!
  // An existing summary at exactly this boundary already represents the requested prefix.
  if (boundary.compactionSummary && !history.slice(foldCount).some((message) => message.compactionSummary)) {
    return { status: 'skipped' }
  }
  const rows = applyDeepestMarker(
    prefix.map((message) => ({
      id: message.id,
      role: message.role,
      parts: message.data.parts ?? [],
      compactionSummary: message.compactionSummary ?? undefined
    }))
  )
  const messages = await toModelMessages(
    rows.map(
      (row) =>
        ({
          id: row.id,
          role: toContentRole(row.role as MessageRole),
          parts: row.parts
        }) as CherryUIMessage
    )
  )

  const compressor = await resolveCompressionModel(settings.compress.modelId?.trim() || input.modelId, {
    id: input.topicId,
    topicId: input.topicId
  })
  signal?.throwIfAborted()
  if (!compressor) return { status: 'blocked', reason: 'model-unavailable' }
  const { providerId, modelId } = parseUniqueModelId(input.modelId)
  const window = compressor.contextWindow ?? modelService.getByKey(providerId, modelId).contextWindow
  if (!window || !Number.isFinite(window) || window <= 0) return { status: 'blocked', reason: 'model-unavailable' }
  const maxOutputTokens = resolveCompressionOutputTokens(window)
  const languageModel = signal
    ? wrapLanguageModel({
        model: compressor.languageModel,
        middleware: {
          specificationVersion: 'v3',
          transformParams: async ({ params }) => ({
            ...params,
            abortSignal: params.abortSignal ? AbortSignal.any([signal, params.abortSignal]) : signal
          })
        }
      })
    : compressor.languageModel
  const summary = await summarizeModelMessages(messages, languageModel, {
    maxOutputTokens,
    maxInputTokens: Math.max(
      COMPACTION_MIN_INPUT_BUDGET,
      Math.floor((window - maxOutputTokens) * COMPACTION_INPUT_SAFETY_RATIO)
    )
  })
  signal?.throwIfAborted()
  if (!summary.trim()) throw new Error('The compression model returned an empty summary')
  const currentSettings = resolveSettings()
  if (!currentSettings.enabled) return { status: 'blocked', reason: 'context-disabled' }
  if (currentSettings.maxMessages != null) return { status: 'blocked', reason: 'message-window' }
  const committed = messageService.commitManualCompaction({
    topicId: input.topicId,
    anchorMessageId: input.anchorMessageId,
    assistantId: topic.assistantId,
    expectedPath: path,
    boundaryId: boundary.id,
    summary
  })
  if (!committed) return { status: 'blocked', reason: 'changed' }
  logger.info('Manually compacted chat context', {
    topicId: input.topicId,
    foldedMessages: foldCount,
    keptMessages: input.keepMessages
  })
  return { status: 'done', foldedMessages: foldCount, keptMessages: input.keepMessages }
}
