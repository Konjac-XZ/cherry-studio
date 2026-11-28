import { describe, expect, it } from 'vitest'

import {
  ASSISTANT_REPLY_BEAUTIFY_SETTINGS,
  postProcessAssistantReplyParts
} from '@shared/utils/assistantReplyPostProcessing'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'

function processTranslation(text: string) {
  return applyTranslationPostProcessors(text, {
    enabled: true,
    markdownEnabled: true,
    targetLanguage: 'zh-cn',
    features: {
      enMarkdownStraightQuotes: false,
      zhCnMarkdownSmartQuotes: true,
      zhMarkdownTextSpacing: true
    }
  })
}

function processChat(text: string) {
  return postProcessAssistantReplyParts([{ type: 'text', text }], ASSISTANT_REPLY_BEAUTIFY_SETTINGS).text
}

function processChatSpacingOnly(text: string) {
  return postProcessAssistantReplyParts([{ type: 'text', text }], { zhMarkdownTextSpacing: true }).text
}

describe.each([
  ['assistant reply with manual beautification', processChat],
  ['assistant reply with automatic spacing', processChatSpacingOnly],
  ['custom translation', processTranslation]
] as const)('%s Markdown spacing', (_name, processText) => {
  it.each([String.raw`查看 C:\Program Files\测试File.exe`, '查看 /测试File.txt'])(
    'preserves the full filesystem path in %s',
    (pathPhrase) => {
      const source = `调用API，${pathPhrase}，然后升级SDK。`
      expect(processText(source)).toBe(`调用 API，${pathPhrase}，然后升级 SDK。`)
    }
  )

  it('preserves a JSON value after a literal unmatched square bracket', () => {
    const json = '{"message":"中文API"}'
    const source = String.raw`升级SDK。日志开头可能是\[1，配置内容是 ${json}，调用API。`
    expect(processText(source)).toBe(String.raw`升级 SDK。日志开头可能是\[1，配置内容是 ${json}，调用 API。`)
  })

  it('spaces prose sharing a paragraph with a literal website address', () => {
    const source = '调用API，网址www.example.com，然后升级SDK。'
    expect(processText(source)).toBe('调用 API，网址www.example.com，然后升级 SDK。')
  })

  it('keeps full reference definitions and spaces their explicit labels', () => {
    const definition = '[稳定ID]: <https://example.com/中文API>'
    const source = ['调用API，[中文SDK][稳定ID]。', '', definition].join('\n')
    const expected = ['调用 API，[中文 SDK][稳定ID]。', '', definition].join('\n')
    expect(processText(source)).toBe(expected)
    expect(processText(expected)).toBe(expected)
  })

  it('keeps the line boundary of a backslash hard break', () => {
    const source = ['查询API\\', '中文SDK。'].join('\n')
    expect(processText(source)).toBe(['查询 API\\', '中文 SDK。'].join('\n'))
  })

  it('preserves a shell command between prose lines in one Markdown paragraph', () => {
    const command = 'git mv 旧File.log 新File.log'
    const source = ['先停止API服务，再执行：', command, '完成后升级SDK。'].join('\n')
    expect(processText(source)).toBe(['先停止 API 服务，再执行：', command, '完成后升级 SDK。'].join('\n'))
  })
})
