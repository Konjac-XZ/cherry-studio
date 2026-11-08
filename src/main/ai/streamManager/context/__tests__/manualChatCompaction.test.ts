import { setupTestDatabase, withRoot } from '@test-helpers/db'
import { MockMainPreferenceServiceUtils } from '@test-mocks/main/PreferenceService'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type * as AiCore from '@cherrystudio/ai-core'
import { messageTable } from '@data/db/schemas/message'
import { topicTable } from '@data/db/schemas/topic'
import { messageService } from '@data/services/MessageService'
import { createUniqueModelId } from '@shared/data/types/model'

import { applyDeepestMarker } from '../compaction'
import { compactChatHistory, restoreChatHistory } from '../manualChatCompaction'

const { summarize, resolveModel } = vi.hoisted(() => ({ summarize: vi.fn(), resolveModel: vi.fn() }))
vi.mock('@cherrystudio/ai-core', async (importOriginal) => ({
  ...(await importOriginal<typeof AiCore>()),
  summarizeModelMessages: summarize
}))
vi.mock('@main/ai/contextBuild/resolveCompressionModel', () => ({ resolveCompressionModel: resolveModel }))

describe('manual chat compaction', () => {
  const dbh = setupTestDatabase()
  const input = {
    topicId: 'manual-topic',
    anchorMessageId: 'm6',
    modelId: createUniqueModelId('p', 'chat'),
    keepMessages: 2
  }
  const path = () => messageService.getPathToNode('m6')
  const served = () =>
    applyDeepestMarker(
      path().map((message) => ({
        id: message.id,
        role: message.role,
        parts: message.data.parts ?? [],
        compactionSummary: message.compactionSummary ?? undefined
      }))
    )

  beforeEach(() => {
    MockMainPreferenceServiceUtils.resetMocks()
    MockMainPreferenceServiceUtils.setPreferenceValue('chat.context_settings.compress.enabled', false)
    resolveModel.mockReset().mockResolvedValue({ languageModel: {}, contextWindow: 8192 })
    summarize.mockReset().mockResolvedValue('Summary of older facts')
    dbh.db.insert(topicTable).values({ id: 'manual-topic', activeNodeId: 'm6', orderKey: 'a' }).run()
    dbh.db
      .insert(messageTable)
      .values(
        withRoot(
          'manual-topic',
          Array.from({ length: 6 }, (_, i) => ({
            id: `m${i + 1}`,
            parentId: i ? `m${i}` : null,
            topicId: 'manual-topic',
            role: i % 2 === 0 ? 'user' : 'assistant',
            data: { parts: [{ type: 'text', text: `MESSAGE_${i + 1}` }] },
            status: 'success',
            siblingsGroupId: 0,
            createdAt: i + 10,
            updatedAt: i + 10,
            stats: i % 2 ? { contextTokens: 120000, inputTokens: 100 } : undefined
          }))
        )
      )
      .run()
  })

  it.each([0, 1, 3])(
    'keeps exactly %i recent messages out of the summary, below the auto threshold and with auto disabled',
    async (keepMessages) => {
      const original = path().map((message) => message.data)
      expect(await compactChatHistory({ ...input, keepMessages })).toEqual({
        status: 'done',
        foldedMessages: 6 - keepMessages,
        keptMessages: keepMessages
      })
      const payload = JSON.stringify(summarize.mock.calls[0][0])
      for (let i = 1; i <= 6; i++) {
        if (i <= 6 - keepMessages) expect(payload).toContain(`MESSAGE_${i}`)
        else expect(payload).not.toContain(`MESSAGE_${i}`)
      }
      expect(path().map((message) => message.data)).toEqual(original)
      expect(served().map((message) => message.id)).toEqual([
        `compaction:m${6 - keepMessages}`,
        ...Array.from({ length: keepMessages }, (_, i) => `m${7 - keepMessages + i}`)
      ])
      expect(
        path()
          .filter((message) => Number(message.id.slice(1)) >= 6 - keepMessages)
          .every((message) => message.stats?.contextTokens === undefined)
      ).toBe(true)
      expect(messageService.getById('m6').stats?.inputTokens).toBe(100)
    }
  )

  it('does not summarize twice at the same boundary', async () => {
    await compactChatHistory(input)
    expect(await compactChatHistory(input)).toEqual({ status: 'skipped' })
    expect(summarize.mock.calls).toHaveLength(1)
  })

  it('restores every current-context marker without a model, even with context disabled and a fixed window', async () => {
    messageService.setCompactionSummary('m2', 'older')
    messageService.setCompactionSummary('m4', 'latest')
    const data = path().map((m) => m.data)
    MockMainPreferenceServiceUtils.setPreferenceValue('chat.context_settings.enabled', false)
    MockMainPreferenceServiceUtils.setPreferenceValue('chat.context_settings.max_messages', 2)
    expect(await restoreChatHistory(input)).toEqual({ status: 'done', foldedMessages: 0, keptMessages: 6 })
    expect(served().map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6'])
    expect(path().map((m) => m.data)).toEqual(data)
    expect(path().every((m) => !m.compactionSummary && m.stats?.contextTokens === undefined)).toBe(true)
    expect(await restoreChatHistory(input)).toEqual({ status: 'skipped' })
    expect(resolveModel).not.toHaveBeenCalled()
  })

  it('restores only the active context and refuses a stale branch', async () => {
    messageService.setCompactionSummary('m1', 'before clear')
    messageService.setCompactionSummary('m4', 'current')
    dbh.db
      .update(messageTable)
      .set({ data: { parts: [{ type: 'data-clear', data: {} }] } })
      .where(eq(messageTable.id, 'm2'))
      .run()
    expect(await restoreChatHistory({ ...input, anchorMessageId: 'm4' })).toEqual({
      status: 'blocked',
      reason: 'changed'
    })
    expect(messageService.getById('m4').compactionSummary).toBe('current')
    expect(await restoreChatHistory(input)).toMatchObject({ status: 'done', keptMessages: 4 })
    expect(messageService.getById('m1').compactionSummary).toBe('before clear')
    expect(messageService.getById('m4').compactionSummary).toBeNull()
  })

  it('restores all raw messages when the retention count covers a previously compacted conversation', async () => {
    await compactChatHistory(input)
    expect(await compactChatHistory({ ...input, keepMessages: 20 })).toEqual({
      status: 'done',
      foldedMessages: 0,
      keptMessages: 6
    })
    expect(served().map((message) => message.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6'])
    expect(path().every((message) => !message.compactionSummary)).toBe(true)
    expect(summarize.mock.calls).toHaveLength(1)
  })

  it('never publishes a late summary after shutdown cancels the operation', async () => {
    const controller = new AbortController()
    const original = path()
    summarize.mockImplementation(async () => {
      controller.abort()
      return 'Late summary'
    })
    await expect(compactChatHistory(input, controller.signal)).rejects.toThrow()
    expect(path()).toEqual(original)
  })

  it('can restore a larger verbatim suffix without including it via an overlapping old summary', async () => {
    messageService.setCompactionSummary('m2', 'EARLY_FACTS')
    messageService.setCompactionSummary('m4', 'OVERLAPS_MESSAGE_4')
    await compactChatHistory({ ...input, keepMessages: 3 })
    const payload = JSON.stringify(summarize.mock.calls[0][0])
    expect(payload).toContain('EARLY_FACTS')
    expect(payload).toContain('MESSAGE_3')
    expect(payload).not.toContain('OVERLAPS_MESSAGE_4')
    expect(payload).not.toContain('MESSAGE_4')
    expect(messageService.getById('m4').compactionSummary).toBeNull()
    expect(served().map((message) => message.id)).toEqual(['compaction:m3', 'm4', 'm5', 'm6'])
  })

  it.each(['empty', 'provider'])('preserves the previous marker and usage when the summary fails: %s', async (kind) => {
    messageService.setCompactionSummary('m2', 'Previous summary')
    const original = path()
    if (kind === 'empty') summarize.mockResolvedValue('  ')
    else summarize.mockRejectedValue(new Error('provider failed'))
    await expect(compactChatHistory(input)).rejects.toThrow()
    expect(path()).toEqual(original)
  })

  it.each(['edit', 'navigation', 'new-marker'])('rejects stale summaries after concurrent %s', async (change) => {
    summarize.mockImplementation(async () => {
      if (change === 'edit')
        dbh.db
          .update(messageTable)
          .set({ data: { parts: [{ type: 'text', text: 'Corrected fact' }] } })
          .where(eq(messageTable.id, 'm1'))
          .run()
      else if (change === 'navigation')
        dbh.db.update(topicTable).set({ activeNodeId: 'm5' }).where(eq(topicTable.id, input.topicId)).run()
      else messageService.setCompactionSummary('m3', 'Newer summary')
      return 'Stale summary'
    })
    expect(await compactChatHistory(input)).toEqual({ status: 'blocked', reason: 'changed' })
    expect(messageService.getById('m4').compactionSummary).toBeNull()
    if (change === 'edit')
      expect(messageService.getById('m1').data.parts).toEqual([{ type: 'text', text: 'Corrected fact' }])
    if (change === 'new-marker') expect(messageService.getById('m3').compactionSummary).toBe('Newer summary')
  })

  it('does not summarize messages before the last clear-context boundary', async () => {
    dbh.db
      .update(messageTable)
      .set({ data: { parts: [{ type: 'data-clear', data: {} }] } })
      .where(eq(messageTable.id, 'm2'))
      .run()
    await compactChatHistory({ ...input, keepMessages: 1 })
    const payload = JSON.stringify(summarize.mock.calls[0][0])
    expect(payload).not.toContain('MESSAGE_1')
    expect(payload).toContain('MESSAGE_3')
    expect(payload).not.toContain('MESSAGE_6')
  })

  it('reports no work when the requested suffix covers the whole conversation', async () => {
    expect(await compactChatHistory({ ...input, keepMessages: 20 })).toEqual({ status: 'skipped' })
    expect(path().every((message) => !message.compactionSummary)).toBe(true)
    expect(summarize.mock.calls).toHaveLength(0)
  })

  it.each([
    ['chat.context_settings.enabled', false, 'context-disabled'],
    ['chat.context_settings.max_messages', 3, 'message-window']
  ] as const)('respects %s without changing user settings', async (key, value, reason) => {
    MockMainPreferenceServiceUtils.setPreferenceValue(key, value)
    expect(await compactChatHistory(input)).toEqual({ status: 'blocked', reason })
    expect(path().every((message) => !message.compactionSummary)).toBe(true)
  })
})
