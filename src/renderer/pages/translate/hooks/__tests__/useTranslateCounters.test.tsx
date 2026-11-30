import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { countTranslateWords, useTranslateCounters, useTranslateOutputCounters } from '../useTranslateCounters'

type CounterProps = Parameters<typeof useTranslateCounters>[0]

describe('useTranslateCounters', () => {
  it.each([
    ['Hello world!', 2],
    ['你好，世界！', 2],
    ['Hello，世界 123', 3],
    ['  ...  ', 0]
  ] as const)('counts word-like segments in %s', (text, expected) => {
    expect(countTranslateWords(text)).toBe(expected)
  })

  it('includes the active directional prompt and optional polish prompt in token estimation', () => {
    const { result, rerender } = renderHook((props: CounterProps) => useTranslateCounters(props), {
      initialProps: {
        input: 'hello',
        nativeLanguage: 'zh-cn',
        nativeToOtherPrompt: 'short prompt',
        otherToNativePrompt: 'a much longer prompt with several extra words',
        polishEnabled: false,
        polishPrompt: 'polish with extra context',
        targetLanguage: 'en-us',
        temporaryPrompt: ''
      }
    })
    const nativeToOtherTokens = result.current.tokenCount

    rerender({
      input: 'hello',
      nativeLanguage: 'zh-cn',
      nativeToOtherPrompt: 'short prompt',
      otherToNativePrompt: 'a much longer prompt with several extra words',
      polishEnabled: false,
      polishPrompt: 'polish with extra context',
      targetLanguage: 'zh-cn',
      temporaryPrompt: ''
    })
    expect(result.current.tokenCount).toBeGreaterThan(nativeToOtherTokens)

    const withoutPolish = result.current.tokenCount
    rerender({
      input: 'hello',
      nativeLanguage: 'zh-cn',
      nativeToOtherPrompt: 'short prompt',
      otherToNativePrompt: 'a much longer prompt with several extra words',
      polishEnabled: true,
      polishPrompt: 'polish with extra context',
      targetLanguage: 'zh-cn',
      temporaryPrompt: ''
    })
    expect(result.current.tokenCount).toBeGreaterThan(withoutPolish)
  })

  it('estimates tokens for temporary text only when an active prompt references it', () => {
    const initialProps: CounterProps = {
      input: 'hello',
      nativeLanguage: 'zh-cn',
      nativeToOtherPrompt: 'translate {{text}}',
      otherToNativePrompt: 'translate {{text}}',
      polishEnabled: false,
      polishPrompt: 'polish {{text}} {{temporary_prompt}}',
      targetLanguage: 'en-us',
      temporaryPrompt: ''
    }
    const { result, rerender } = renderHook((props: CounterProps) => useTranslateCounters(props), { initialProps })
    const withoutTemporaryPrompt = result.current.tokenCount
    const temporaryPrompt = 'keep all technical details and use a clear style appropriate for formal documentation'

    rerender({ ...initialProps, temporaryPrompt })
    expect(result.current.tokenCount).toBe(withoutTemporaryPrompt)

    rerender({ ...initialProps, nativeToOtherPrompt: 'translate {{text}} {{temporary_prompt}}', temporaryPrompt })
    expect(result.current.tokenCount).toBeGreaterThan(withoutTemporaryPrompt)

    rerender({ ...initialProps, polishEnabled: true })
    const polishWithoutTemporaryPrompt = result.current.tokenCount
    rerender({ ...initialProps, polishEnabled: true, temporaryPrompt })
    expect(result.current.tokenCount).toBeGreaterThan(polishWithoutTemporaryPrompt)
  })

  it('prefers reported output tokens and falls back to estimating the translated text', () => {
    const { result, rerender } = renderHook(
      ({ output, reportedOutputTokens }: { output: string; reportedOutputTokens?: number }) =>
        useTranslateOutputCounters(output, reportedOutputTokens),
      {
        initialProps: {
          output: 'Hello translated world',
          reportedOutputTokens: undefined as number | undefined
        }
      }
    )
    const estimatedTokens = result.current.tokenCount

    rerender({ output: 'Hello translated world', reportedOutputTokens: 17 })

    expect(result.current).toEqual({ wordCount: 3, tokenCount: 17 })
    expect(estimatedTokens).toBeGreaterThan(0)
  })
})
