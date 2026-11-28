import { describe, expect, it } from 'vitest'

import {
  ASSISTANT_REPLY_BEAUTIFY_SETTINGS,
  postProcessAssistantReplyParts
} from '@shared/utils/assistantReplyPostProcessing'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe.each([
  ['automatic spacing', normalizeZhMarkdownTextSpacing],
  [
    'manual beautification',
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
] as const)('%s', (_name, processText) => {
  it('preserves actual JSON after documenting a JSON opening token in inline code', () => {
    const token = '`["`'
    const json = '{"name":"中文API"}'
    const result = processText(`前缀是 ${token}，数据是 ${json}，检查SDK。`)
    expect(result).toBe(`前缀是 ${token}，数据是 ${json}，检查 SDK。`)
  })

  it('keeps a reference and its destination across GFM footnotes while spacing the explanation', () => {
    const source = '检查SDK[^部署API]。\n\n[^部署API]: 使用[项目API](<https://example.org/部署API>)。'
    const expected = '检查 SDK[^部署API]。\n\n[^部署API]: 使用[项目 API](<https://example.org/部署API>)。'
    expect(processText(source)).toBe(expected)
    expect(processText(expected)).toBe(expected)
  })
})
