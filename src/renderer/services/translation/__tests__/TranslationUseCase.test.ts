import { describe, expect, it, vi } from 'vitest'

import { determineTargetLanguage } from '@renderer/utils/translate'
import { parsePersistedLangCode, type TranslateLangCode } from '@shared/data/preference/preferenceTypes'
import type { UniqueModelId } from '@shared/data/types/model'
import type { TranslateHistory } from '@shared/data/types/translate'

import { executePreparedTranslation, prepareTranslation, type TranslationPreparationPorts } from '../TranslationUseCase'

const modelId = 'openai:gpt-5' as UniqueModelId
const polishModelId = 'anthropic:claude-sonnet-4' as UniqueModelId

const history = (overrides: Partial<TranslateHistory> = {}): TranslateHistory => ({
  id: '01988f5c-b9f0-7000-8000-000000000001',
  sourceText: 'hello',
  targetText: '你好',
  sourceLanguage: parsePersistedLangCode('en-us'),
  targetLanguage: parsePersistedLangCode('zh-cn'),
  modelId,
  cacheKey: 'translate:openai:gpt-5:en-us:zh-cn:hello',
  star: false,
  createdAt: '2026-08-06T00:00:00.000Z',
  updatedAt: '2026-08-06T00:00:00.000Z',
  ...overrides,
  kind: overrides.kind ?? 'text'
})

const ports = (overrides: Partial<TranslationPreparationPorts> = {}): TranslationPreparationPorts => ({
  detectLanguage: vi.fn(async () => 'en-us'),
  determineTargetLanguage: vi.fn((source, target, bidirectional, pair, nativeLanguage) => {
    if (bidirectional) {
      if (nativeLanguage) return { success: true as const, language: nativeLanguage }
      if (source === pair[0]) return { success: true as const, language: pair[1] }
      if (source === pair[1]) return { success: true as const, language: pair[0] }
    }
    return source === target ? { success: false as const } : { success: true as const, language: target }
  }),
  findBySourceText: vi.fn(async () => []),
  findCached: vi.fn(async () => undefined),
  plan: vi.fn(async (_target, operation) => ({
    modelId: operation === 'polish' ? polishModelId : modelId,
    usesTemporaryPrompt: false
  })),
  ...overrides
})

const command = {
  bidirectionalPair: ['en-us', 'zh-cn'] as [TranslateLangCode, TranslateLangCode],
  isBidirectional: true,
  mode: 'translate' as const,
  nativeLanguage: 'zh-cn' as const,
  sourceLanguage: 'auto' as const,
  sourceText: 'hello',
  targetLanguage: 'en-us' as const
}

describe('TranslationUseCase', () => {
  it.each(['auto', 'en-us'] as const)(
    'reuses polished history for an unpolished request with %s source language',
    async (sourceLanguage) => {
      const polished = history({ cacheKey: `polish-translate:${modelId}:${polishModelId}:en-us:zh-cn:hello` })
      const adapter = ports({ findBySourceText: vi.fn(async () => [polished]) })

      const result = await prepareTranslation({ ...command, sourceLanguage }, adapter)

      expect(result).toMatchObject({
        status: 'cache_hit',
        history: polished,
        value: { mode: 'translate', sourceLanguage: 'en-us', targetLanguage: 'zh-cn', translateModelId: modelId }
      })
      expect(adapter.plan).not.toHaveBeenCalledWith('zh-cn', 'polish')
    }
  )

  it('does not reuse unpolished history for a polish request', async () => {
    const unpolished = history()
    const adapter = ports({
      findBySourceText: vi.fn(async () => [unpolished]),
      findCached: vi.fn(async (cacheKey) => (cacheKey === unpolished.cacheKey ? unpolished : undefined))
    })

    await expect(prepareTranslation({ ...command, mode: 'polish_then_translate' }, adapter)).resolves.toMatchObject({
      status: 'ready',
      value: { mode: 'polish_then_translate', polishModelId }
    })
  })

  it.each(['auto', 'en-us'] as const)(
    'reuses legacy polished history with %s source language',
    async (sourceLanguage) => {
      const polished = history({ cacheKey: `polish-translate:${modelId}:old-polish-model:en-us:zh-cn:hello` })
      const adapter = ports({
        detectLanguage: async () => {
          throw new Error('A cache hit should not detect the language')
        },
        findBySourceText: async () => [history(), polished],
        plan: async (_target, operation) => {
          if (operation === 'polish') throw new Error('A cache hit should not resolve the polish model')
          return { modelId, usesTemporaryPrompt: false }
        }
      })

      await expect(
        prepareTranslation({ ...command, mode: 'polish_then_translate', sourceLanguage }, adapter)
      ).resolves.toMatchObject({ status: 'cache_hit', history: polished })
    }
  )

  it.each(['polish_then_translate', 'translate'] as const)(
    'reuses a newly saved polished entry for %s before detecting the language again',
    async (mode) => {
      const saved: TranslateHistory[] = []
      const detectLanguage = vi.fn<TranslationPreparationPorts['detectLanguage']>().mockResolvedValueOnce('en-us')
      const adapter = ports({ detectLanguage, findBySourceText: async () => saved })
      const first = await prepareTranslation({ ...command, mode: 'polish_then_translate' }, adapter)
      if (first.status !== 'ready') throw new Error('Expected a new translation')
      await executePreparedTranslation(first.value, {
        postProcess: (content) => content,
        saveHistory: async (input) => {
          saved.push(
            history({
              ...input,
              sourceLanguage: parsePersistedLangCode(input.sourceLanguage),
              targetLanguage: parsePersistedLangCode(input.targetLanguage)
            })
          )
        },
        translate: async ({ operation }) => (operation === 'polish' ? 'polished' : '译文')
      })

      await expect(prepareTranslation({ ...command, mode }, adapter)).resolves.toMatchObject({
        status: 'cache_hit',
        history: { targetText: '译文' }
      })
      expect(detectLanguage).toHaveBeenCalledTimes(1)
    }
  )

  it.each([
    `polish-translate:old-model:${polishModelId}:en-us:zh-cn:hello`,
    `polish-translate:${modelId}:${polishModelId}:en-us:ja-jp:hello`,
    `polish-translate:${modelId}:${polishModelId}:en-us:zh-cn:different text`
  ])('rejects incompatible polished cache identity %s', async (cacheKey) => {
    const adapter = ports({ findBySourceText: vi.fn(async () => [history({ cacheKey })]) })

    await expect(prepareTranslation({ ...command, sourceLanguage: 'en-us' }, adapter)).resolves.toMatchObject({
      status: 'ready'
    })
  })

  it('bypasses polished history when a plain translation is forcibly refreshed', async () => {
    const polished = history({ cacheKey: `polish-translate:${modelId}:${polishModelId}:en-us:zh-cn:hello` })
    const adapter = ports({ findBySourceText: vi.fn(async () => [polished]) })

    await expect(prepareTranslation({ ...command, forceRefresh: true }, adapter)).resolves.toMatchObject({
      status: 'ready'
    })
  })

  it('keeps temporary-prompt translations out of ordinary history reuse', async () => {
    const ordinary = history()
    let savedHistory = ordinary
    let activeTemporaryPrompt = true
    const adapter = ports({
      findBySourceText: vi.fn(async () => [savedHistory]),
      findCached: vi.fn(async (cacheKey) => (cacheKey === savedHistory.cacheKey ? savedHistory : undefined)),
      plan: async (_target, operation) => ({
        modelId: operation === 'polish' ? polishModelId : modelId,
        usesTemporaryPrompt: activeTemporaryPrompt && operation === 'translate'
      })
    })

    const prepared = await prepareTranslation(command, adapter)
    expect(prepared).toMatchObject({ status: 'ready' })
    if (prepared.status !== 'ready') throw new Error('Expected a new translation')

    activeTemporaryPrompt = false
    const preparedPolish = await prepareTranslation(
      { ...command, mode: 'polish_then_translate', temporaryPromptInPolish: true },
      adapter
    )
    if (preparedPolish.status !== 'ready') throw new Error('Expected a new polished translation')

    for (const temporaryTranslation of [prepared, preparedPolish]) {
      savedHistory = history({ cacheKey: temporaryTranslation.value.cacheKey, targetText: 'Temporary result' })
      await expect(prepareTranslation(command, adapter)).resolves.toMatchObject({ status: 'ready' })
    }

    savedHistory = ordinary
    await expect(prepareTranslation(command, adapter)).resolves.toMatchObject({
      status: 'cache_hit',
      history: ordinary
    })
  })

  it('restores compatible language decisions from history before detection', async () => {
    const compatible = history()
    const adapter = ports({ findBySourceText: vi.fn(async () => [compatible]) })

    const result = await prepareTranslation(command, adapter)

    expect(result).toMatchObject({
      status: 'cache_hit',
      history: compatible,
      value: { sourceLanguage: 'en-us', targetLanguage: 'zh-cn', translateModelId: modelId }
    })
    expect(adapter.detectLanguage).not.toHaveBeenCalled()
    expect(adapter.findCached).not.toHaveBeenCalled()
  })

  it('skips stale history identities and detects normally', async () => {
    const adapter = ports({
      findBySourceText: vi.fn(async () => [history({ cacheKey: 'translate:old-model:en-us:zh-cn:hello' })])
    })

    const result = await prepareTranslation(command, adapter)

    expect(result).toMatchObject({ status: 'ready', value: { sourceLanguage: 'en-us', targetLanguage: 'zh-cn' } })
    expect(adapter.detectLanguage).toHaveBeenCalledWith('hello', undefined)
  })

  it('freezes both execution models and keys the cache by the translation model', async () => {
    const adapter = ports()
    const result = await prepareTranslation({ ...command, mode: 'polish_then_translate' }, adapter)

    expect(result).toMatchObject({
      status: 'ready',
      value: {
        translateModelId: modelId,
        polishModelId,
        cacheKey: `polish-translate:${modelId}:en-us:zh-cn:hello`
      }
    })
  })

  it('uses preprocessed source text consistently across preparation', async () => {
    const adapter = ports()
    const result = await prepareTranslation({ ...command, sourceText: 'hello normalized' }, adapter)

    expect(result).toMatchObject({
      status: 'ready',
      value: {
        sourceText: 'hello normalized',
        cacheKey: `translate:${modelId}:en-us:zh-cn:hello normalized`
      }
    })
    expect(adapter.detectLanguage).toHaveBeenCalledWith('hello normalized', undefined)
  })

  it('prepares outside-pair detected text for translation to the configured native language', async () => {
    const adapter = ports({
      detectLanguage: vi.fn(async () => 'ja-jp'),
      determineTargetLanguage
    })

    const result = await prepareTranslation({ ...command, sourceText: '日本語の文章' }, adapter)

    expect(result).toMatchObject({
      status: 'ready',
      value: {
        sourceLanguage: 'ja-jp',
        targetLanguage: 'zh-cn',
        cacheKey: `translate:${modelId}:ja-jp:zh-cn:日本語の文章`
      }
    })
    expect(adapter.plan).toHaveBeenCalledWith('zh-cn', 'translate')
  })

  it('keeps same-language and outside-pair decisions distinct', async () => {
    await expect(
      prepareTranslation(
        command,
        ports({
          determineTargetLanguage: vi.fn(() => ({ success: false as const, errorType: 'not_in_pair' as const }))
        })
      )
    ).resolves.toEqual({ status: 'not_in_pair', sourceLanguage: 'en-us' })

    await expect(
      prepareTranslation(
        command,
        ports({
          determineTargetLanguage: vi.fn(() => ({ success: false as const, errorType: 'same_language' as const }))
        })
      )
    ).resolves.toEqual({ status: 'same_language', sourceLanguage: 'en-us' })
  })

  it('executes polish, translation, display processing, and raw history in order', async () => {
    const events: string[] = []
    const result = await executePreparedTranslation(
      {
        cacheKey: `polish-translate:${modelId}:${polishModelId}:en-us:zh-cn:hello`,
        mode: 'polish_then_translate',
        polishModelId,
        sourceLanguage: 'en-us',
        sourceText: 'normalized hello',
        targetLanguage: 'zh-cn',
        translateModelId: modelId
      },
      {
        postProcess: (text) => {
          events.push('process')
          return `processed:${text}`
        },
        saveHistory: vi.fn(async (input) => {
          events.push(`save:${input.targetText}`)
        }),
        translate: vi.fn(async ({ operation, text, onUpdate }) => {
          events.push(`${operation}:${text}`)
          const output = operation === 'polish' ? 'polished' : 'raw translation'
          onUpdate?.(output)
          return output
        })
      }
    )

    expect(result).toMatchObject({
      polishedText: 'polished',
      rawText: 'raw translation',
      displayText: 'processed:raw translation'
    })
    expect(events).toEqual(['polish:normalized hello', 'translate:polished', 'process', 'save:raw translation'])
  })

  it('returns the translated result when history persistence fails', async () => {
    const persistenceError = new Error('db unavailable')
    const result = await executePreparedTranslation(
      {
        cacheKey: `translate:${modelId}:en-us:zh-cn:hello`,
        mode: 'translate',
        sourceLanguage: 'en-us',
        sourceText: 'hello',
        targetLanguage: 'zh-cn',
        translateModelId: modelId
      },
      {
        postProcess: (text) => text,
        saveHistory: vi.fn(async () => {
          throw persistenceError
        }),
        translate: vi.fn(async () => 'raw translation')
      }
    )

    expect(result).toMatchObject({ rawText: 'raw translation', historyError: persistenceError })
  })

  it('threads one signal through polish and translation and suppresses completion effects after abort', async () => {
    const controller = new AbortController()
    const postProcess = vi.fn((text: string) => text)
    const saveHistory = vi.fn(async () => undefined)
    const translate = vi.fn(async ({ operation, signal }: { operation: string; signal?: AbortSignal }) => {
      expect(signal).toBe(controller.signal)
      if (operation === 'polish') return 'polished'
      controller.abort()
      return 'late translation'
    })

    await expect(
      executePreparedTranslation(
        {
          cacheKey: `polish-translate:${modelId}:${polishModelId}:en-us:zh-cn:hello`,
          mode: 'polish_then_translate',
          polishModelId,
          sourceLanguage: 'en-us',
          sourceText: 'hello',
          targetLanguage: 'zh-cn',
          translateModelId: modelId
        },
        { postProcess, saveHistory, translate },
        { signal: controller.signal }
      )
    ).rejects.toMatchObject({ name: 'AbortError' })

    expect(translate).toHaveBeenCalledTimes(2)
    expect(postProcess).not.toHaveBeenCalled()
    expect(saveHistory).not.toHaveBeenCalled()
  })
})
