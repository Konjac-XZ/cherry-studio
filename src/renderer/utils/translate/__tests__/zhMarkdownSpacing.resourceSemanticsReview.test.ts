import { describe, expect, it } from 'vitest'

import {
  ASSISTANT_REPLY_BEAUTIFY_SETTINGS,
  postProcessAssistantReplyParts
} from '@shared/utils/assistantReplyPostProcessing'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'

describe.each([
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
] as const)('%s', (_label, processSpacing) => {
  it.each(['s3://assets/中文版（试用SDK）/部署API/手册.zip', 'file:///tmp/中文版（试用SDK）/部署API/手册.zip'])(
    'preserves the path encoded in a whitespace-delimited URL %s',
    (url) => {
      const source = `使用API，资源地址 ${url} ，再部署SDK。`
      expect(processSpacing(source)).toBe(`使用 API，资源地址 ${url} ，再部署 SDK。`)
    }
  )
})
