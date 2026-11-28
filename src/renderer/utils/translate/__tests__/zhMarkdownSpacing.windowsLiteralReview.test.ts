import { describe, expect, it } from 'vitest'

import {
  ASSISTANT_REPLY_BEAUTIFY_SETTINGS,
  postProcessAssistantReplyParts
} from '@shared/utils/assistantReplyPostProcessing'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'

describe.each([
  [
    'automatic assistant spacing',
    (text: string) => postProcessAssistantReplyParts([{ type: 'text', text }], { zhMarkdownTextSpacing: true }).text
  ],
  [
    'manual assistant beautification',
    (text: string) => postProcessAssistantReplyParts([{ type: 'text', text }], ASSISTANT_REPLY_BEAUTIFY_SETTINGS).text
  ],
  [
    'custom translation',
    (text: string) =>
      applyTranslationPostProcessors(text, {
        enabled: true,
        markdownEnabled: true,
        targetLanguage: 'zh-cn',
        features: { enMarkdownStraightQuotes: false, zhCnMarkdownSmartQuotes: true, zhMarkdownTextSpacing: true }
      })
  ]
] as const)('%s', (_consumer, process) => {
  it.each([String.raw`.\中文SDK\日志API.txt`, String.raw`..\工具SDK\发布API.zip`])(
    'preserves a Windows relative path %s when formatting nearby prose',
    (path) => {
      expect(process(`打开SDK日志，路径是 ${path}，再检查API。`)).toBe(`打开 SDK 日志，路径是 ${path}，再检查 API。`)
    }
  )
})
