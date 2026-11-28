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
  it('keeps a JSON payload that spans multiple Markdown paragraphs', () => {
    const payload = ['{', '  "request": "查询API",', '', '  "result": ["示例SDK", "中文CLI"]', '}'].join('\n')
    expect(JSON.parse(payload)).toEqual({ request: '查询API', result: ['示例SDK', '中文CLI'] })
    expect(process(['返回JSON：', payload, '检查API。'].join('\n\n'))).toBe(
      ['返回 JSON：', payload, '检查 API。'].join('\n\n')
    )
  })

  it.each([
    ['a pipeline continued on a separate line', ["$ printf '%s\\n' '中文API' |", "  grep '中文API'"]],
    ['a command with multiple here-documents', ["$ cat <<'FIRST' <<'SECOND'", '中文API', 'FIRST', '参考SDK', 'SECOND']]
  ])('keeps %s unchanged', (_description, command) => {
    const transcript = command.join('\n')
    expect(process(['运行CLI：', transcript, '检查API。'].join('\n\n'))).toBe(
      ['运行 CLI：', transcript, '检查 API。'].join('\n\n')
    )
  })
})
