import { setupTestDatabase } from '@test-helpers/db'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BaseService } from '@main/core/lifecycle/BaseService'
import { temporaryChatService } from '@main/data/services/TemporaryChatService'
import type { ManualChatCompactionResult } from '@shared/ai/manualChatCompaction'
import { createUniqueModelId } from '@shared/data/types/model'

import { AiStreamManager } from '../AiStreamManager'
import type { AiStreamManagerConfig } from '../types'

const { compact, restore } = vi.hoisted(() => ({ compact: vi.fn(), restore: vi.fn() }))
vi.mock('../context/manualChatCompaction', () => ({ compactChatHistory: compact, restoreChatHistory: restore }))

describe('manual compaction admission', () => {
  setupTestDatabase()
  let manager: AiStreamManager
  const request = { topicId: 'chat', anchorMessageId: 'last', modelId: createUniqueModelId('p', 'm'), keepMessages: 3 }

  beforeEach(async () => {
    BaseService.resetInstances()
    const Ctor = AiStreamManager as unknown as new (config?: Partial<AiStreamManagerConfig>) => AiStreamManager
    manager = new Ctor()
    await (manager as unknown as { onInit(): Promise<void> }).onInit()
    compact.mockReset().mockResolvedValue({ status: 'done', foldedMessages: 4, keptMessages: 3 })
    restore.mockReset().mockResolvedValue({ status: 'done', foldedMessages: 0, keptMessages: 7 })
  })
  afterEach(() => BaseService.resetInstances())

  it('rejects paused admission and admits again after the pause is released', async () => {
    const hold = manager.pause('restore')
    expect(await manager.compactChatContext(request)).toEqual({ status: 'blocked', reason: 'paused' })
    hold.dispose()
    expect(await manager.compactChatContext(request)).toEqual({ status: 'done', foldedMessages: 4, keptMessages: 3 })
  })

  it('gates restoration with the same pause, busy and unsupported-topic rules', async () => {
    const hold = manager.pause('backup')
    expect(await manager.restoreChatContext(request)).toEqual({ status: 'blocked', reason: 'paused' })
    hold.dispose()
    expect(await manager.restoreChatContext({ ...request, topicId: 'agent-session:x' })).toEqual({
      status: 'blocked',
      reason: 'unsupported'
    })
    let finish!: (result: ManualChatCompactionResult) => void
    compact.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const work = manager.compactChatContext(request)
    await vi.waitFor(() => expect(manager.hasUnsettledTopicWork('chat')).toBe(true))
    expect(await manager.restoreChatContext(request)).toEqual({ status: 'blocked', reason: 'busy' })
    finish({ status: 'done', foldedMessages: 4, keptMessages: 3 })
    await work
    expect(await manager.restoreChatContext(request)).toEqual({ status: 'done', foldedMessages: 0, keptMessages: 7 })
  })

  it('includes admitted compactions in restore drain and topic busy checks', async () => {
    let finish!: (result: ManualChatCompactionResult) => void
    compact.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const operation = manager.compactChatContext(request)
    await vi.waitFor(() =>
      expect(manager.listActiveWork()).toContainEqual({ id: 'compaction:chat', summary: 'manual context compaction' })
    )
    expect(manager.hasUnsettledTopicWork('chat')).toBe(true)
    expect(await manager.compactChatContext(request)).toEqual({ status: 'blocked', reason: 'busy' })
    const hold = manager.pause('restore')
    expect(await manager.drainInFlight({ timeoutMs: 5 })).toEqual({ stragglerIds: ['compaction:chat'] })
    finish({ status: 'done', foldedMessages: 4, keptMessages: 3 })
    await operation
    expect(await manager.drainInFlight({ timeoutMs: 100 })).toEqual({ stragglerIds: [] })
    expect(manager.hasUnsettledTopicWork('chat')).toBe(false)
    hold.dispose()
  })

  it('releases the topic lock after a failed compaction', async () => {
    compact.mockRejectedValueOnce(new Error('provider unavailable'))
    await expect(manager.compactChatContext(request)).rejects.toThrow('provider unavailable')
    expect(manager.hasUnsettledTopicWork('chat')).toBe(false)
    expect(await manager.compactChatContext(request)).toMatchObject({ status: 'done' })
  })

  it('cancels and waits for a lone compaction during shutdown, then closes admission', async () => {
    compact.mockImplementation(
      (_input, signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        })
    )
    const outcome = manager.compactChatContext(request).catch((error) => error)
    await vi.waitFor(() => expect(manager.hasUnsettledTopicWork('chat')).toBe(true))
    await (manager as unknown as { onStop(): Promise<void> }).onStop()
    expect(await outcome).toMatchObject({ name: 'AbortError' })
    expect(manager.hasUnsettledTopicWork('chat')).toBe(false)
    expect(await manager.compactChatContext(request)).toEqual({ status: 'blocked', reason: 'paused' })
  })

  it('leaves native Agent-session and temporary-chat compaction to their existing runtimes', async () => {
    const temp = temporaryChatService.createTopic({ name: 'temporary' })
    try {
      expect(await manager.compactChatContext({ ...request, topicId: temp.id })).toEqual({
        status: 'blocked',
        reason: 'unsupported'
      })
      expect(await manager.compactChatContext({ ...request, topicId: 'agent-session:session' })).toEqual({
        status: 'blocked',
        reason: 'unsupported'
      })
      expect(compact.mock.calls).toHaveLength(0)
    } finally {
      temporaryChatService.deleteTopic(temp.id)
    }
  })
})
