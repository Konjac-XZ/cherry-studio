import { describe, expect, it } from 'vitest'

import {
  ASSISTANT_REPLY_BEAUTIFY_SETTINGS,
  postProcessAssistantReplyParts
} from '@shared/utils/assistantReplyPostProcessing'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'

describe.each([
  [
    'automatic assistant reply spacing',
    (text: string) => postProcessAssistantReplyParts([{ type: 'text', text }], { zhMarkdownTextSpacing: true }).text
  ],
  [
    'manual reply beautification',
    (text: string) => postProcessAssistantReplyParts([{ type: 'text', text }], ASSISTANT_REPLY_BEAUTIFY_SETTINGS).text
  ],
  [
    'custom translation post-processing',
    (text: string) =>
      applyTranslationPostProcessors(text, {
        markdownEnabled: true,
        targetLanguage: 'zh-cn',
        features: {
          enMarkdownStraightQuotes: false,
          zhCnMarkdownSmartQuotes: true,
          zhMarkdownTextSpacing: true
        }
      })
  ]
] as const)('%s', (_consumer, process) => {
  it.each([
    'ftp://host/releases/工具(中文版SDK).zip',
    'file:///home/me/工具(中文版SDK).zip',
    '/tmp/releases/工具(中文版SDK).zip'
  ])('keeps balanced parentheses and a mixed-script filename in the address %s', (url) => {
    expect(process(`下载SDK，地址 ${url}，然后调用API。`)).toBe(`下载 SDK，地址 ${url}，然后调用 API。`)
  })

  it('preserves a valid JSON payload after an adjacent bracketed log prefix', () => {
    const payload = '{"message":"调用API"}'
    expect(process(`检查SDK，原始日志是 [1:${payload}]，然后调用API。`)).toBe(
      `检查 SDK，原始日志是 [1:${payload}]，然后调用 API。`
    )
  })
})
