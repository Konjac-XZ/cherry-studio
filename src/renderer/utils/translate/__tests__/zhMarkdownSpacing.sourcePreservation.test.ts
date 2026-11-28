import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { describe, expect, it } from 'vitest'

import { findBareFilePathMatches } from '@renderer/components/chat/messages/markdown/plugins/rehypeBareFilePaths'
import {
  ASSISTANT_REPLY_BEAUTIFY_SETTINGS,
  postProcessAssistantReplyParts
} from '@shared/utils/assistantReplyPostProcessing'
import { remarkHtmlArtifact } from '@shared/utils/remarkHtmlArtifact'
import { remarkLiteralAutolinkFix } from '@shared/utils/remarkLiteralAutolinkFix'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

const completeHtml = ['<!doctype html>', '<html><body>', '', '中文SDK', '', '</body></html>'].join('\n')
const filePath = '/tmp/releases/工具!版SDK.zip'
const htmlArtifactParser = unified().use(remarkParse).use(remarkHtmlArtifact)
const actualAutolinkParser = unified().use(remarkParse).use(remarkGfm).use(remarkLiteralAutolinkFix)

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
] as const)('%s', (_title, processSpacing) => {
  it('preserves a JSON value rendered inside a blockquote', () => {
    const payload = ['> {', '>   "key": "中文SDK"', '> }']
    expect(processSpacing(['> 返回JSON：', ...payload, '> 处理API。'].join('\n'))).toBe(
      ['> 返回 JSON：', ...payload, '> 处理 API。'].join('\n')
    )
  })

  it.each([
    ["$ cat <<'EOF'", '中文SDK', 'EOF'],
    ["$ printf '%s\\n' '中文SDK", "验证API'"]
  ])('preserves each line of the shell command %s', (...command) => {
    expect(processSpacing(['执行CLI：', ...command, '检查API。'].join('\n'))).toBe(
      ['执行 CLI：', ...command, '检查 API。'].join('\n')
    )
  })

  it('preserves a filename recognized by the chat renderer', () => {
    const source = `使用 ${filePath}，处理API。`
    expect(findBareFilePathMatches(source, 'posix')).toEqual([expect.objectContaining({ path: filePath })])
    expect(processSpacing(source)).toBe(`使用 ${filePath}，处理 API。`)
  })

  it('spaces prose around a complete raw HTML artifact without modifying it', () => {
    const source = `预览HTML：\n\n${completeHtml}\n\n完成API。`
    const nodes = htmlArtifactParser.runSync(htmlArtifactParser.parse(source), source).children
    expect(nodes).toContainEqual(expect.objectContaining({ type: 'code', lang: 'html', value: completeHtml }))
    expect(processSpacing(source)).toBe(`预览 HTML：\n\n${completeHtml}\n\n完成 API。`)
  })
})

it('spaces the rendered prose following a bold literal autolink', () => {
  const url = 'https://example.com/path'
  const source = `**${url}**中文版SDK`
  const nodes = actualAutolinkParser.runSync(actualAutolinkParser.parse(source), source).children
  expect(nodes).toContainEqual(
    expect.objectContaining({
      type: 'paragraph',
      children: [
        { type: 'strong', children: [{ type: 'link', url, title: null, children: [{ type: 'text', value: url }] }] },
        { type: 'text', value: '中文版SDK' }
      ]
    })
  )
  expect(normalizeZhMarkdownTextSpacing(source)).toContain('中文版 SDK')
})

it.each([
  ['&#20013;ABC', '&#20013; ABC'],
  ['**中文**&#65;测试SDK', '**中文** &#65; 测试 SDK'],
  ['介绍**新版本SDK**给~~老API~~用户。', '介绍**新版本 SDK** 给~~老 API~~ 用户。']
])('spaces rendered prose in %s and is idempotent', (source, expected) => {
  expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
  expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
})

it.each([
  ['~~旧API~~，请升级SDK。', '~~旧 API~~，请升级 SDK。'],
  ['...继续调用SDK。', '...继续调用 SDK。']
])('does not confuse visible Markdown punctuation with a path in %s', (source, expected) => {
  expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
})
