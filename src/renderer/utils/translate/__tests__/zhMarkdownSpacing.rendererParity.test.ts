import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { expect, it } from 'vitest'

import { findBareFilePathMatches } from '@renderer/components/chat/messages/markdown/plugins/rehypeBareFilePaths'
import { remarkLiteralAutolinkFix } from '@shared/utils/remarkLiteralAutolinkFix'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

it.each([
  ['posix', '/tmp/releases/工具,中文版SDK.zip'],
  ['posix', "/tmp/releases/O'Brien中文版SDK.zip"],
  ['posix', '/tmp/releases/{工具API}.zip'],
  ['windows', String.raw`C:\releases\O'Brien中文版SDK.zip`]
] as const)('keeps the path recognized by the %s chat renderer in %s', (platform, path) => {
  const source = `更新API，下载 ${path} 并检查SDK。`
  expect(findBareFilePathMatches(source, platform)).toEqual([expect.objectContaining({ path })])
  const output = normalizeZhMarkdownTextSpacing(source)
  expect(findBareFilePathMatches(output, platform)).toEqual([expect.objectContaining({ path })])
  expect(output).toBe(`更新 API，下载 ${path} 并检查 SDK。`)
})

it('preserves an explicitly prompted shell heredoc inside a Markdown blockquote', () => {
  const command = ["> $ cat <<'EOF'", '> 中文SDK', '> EOF']
  const source = ['> 执行CLI：', ...command, '> 检查API。'].join('\n')
  expect(normalizeZhMarkdownTextSpacing(source)).toBe(['> 执行 CLI：', ...command, '> 检查 API。'].join('\n'))
})

it('spaces both prose segments flanking a bold literal link', () => {
  const url = 'https://example.com/releases'
  const source = `查询SDK**${url}**中文版API`
  const parser = unified().use(remarkParse).use(remarkGfm).use(remarkLiteralAutolinkFix)
  const paragraph = parser.runSync(parser.parse(source), source).children[0]
  expect(paragraph).toMatchObject({
    type: 'paragraph',
    children: [
      { type: 'text', value: '查询SDK' },
      { type: 'strong', children: [{ type: 'link', url }] },
      { type: 'text', value: '中文版API' }
    ]
  })
  expect(normalizeZhMarkdownTextSpacing(source)).toBe(`查询 SDK**${url}**中文版 API`)
})
