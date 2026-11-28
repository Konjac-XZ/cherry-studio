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
    ['a shell heredoc with a blank line', ["$ cat <<'EOF'", '中文API', '', '示例SDK', 'EOF'].join('\n')],
    ['a PowerShell transcript with its native prompt', String.raw`PS C:\Users\me> Write-Output "中文API"`]
  ])('preserves %s and spaces the surrounding prose', (_description, transcript) => {
    const source = ['检查API。', transcript, '然后升级SDK。'].join('\n\n')
    const expected = ['检查 API。', transcript, '然后升级 SDK。'].join('\n\n')

    expect(process(source)).toBe(expected)
  })
})
