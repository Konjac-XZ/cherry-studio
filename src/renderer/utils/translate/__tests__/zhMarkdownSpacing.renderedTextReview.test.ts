import { expect, it } from 'vitest'

import {
  ASSISTANT_REPLY_BEAUTIFY_SETTINGS,
  postProcessAssistantReplyParts
} from '@shared/utils/assistantReplyPostProcessing'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'

it.each([
  [
    'automatic assistant reply',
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
] as const)('keeps whitespace expressed as Markdown character references in %s', (_mode, processText) => {
  const source = '中文&nbsp;SDK、SDK&#32;中文，再检查API。'
  const output = processText(source)

  expect(output).toBe('中文&nbsp;SDK、SDK&#32;中文，再检查 API。')
  expect(processText(output)).toBe(output)
})
