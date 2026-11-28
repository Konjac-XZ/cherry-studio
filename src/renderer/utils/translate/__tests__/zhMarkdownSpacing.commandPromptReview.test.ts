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
    '$ 7z x -o中文目录SDK tools.zip',
    'dev@host:~$ grep 中文API.log app.txt',
    String.raw`C:\Users\dev>findstr "中文API" app.txt`
  ])('preserves the executable arguments after an explicit shell prompt: %s', (command) => {
    const source = ['先解压SDK。', command, '再检查API。'].join('\n\n')
    const expected = ['先解压 SDK。', command, '再检查 API。'].join('\n\n')

    expect(process(source)).toBe(expected)
  })
})
