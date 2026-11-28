import { expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

it.each([
  ['quoted Windows path with a space in its filename', String.raw`“C:\Program Files\日志 测试File.txt”`],
  ['quoted POSIX path with a space in its filename', '“/tmp/日志 测试File.txt”'],
  ['bare IPv6 URL with a mixed-script path', 'http://[2001:db8::1]/中文SDK']
])('preserves a %s in surrounding prose', (_name, resource) => {
  const source = `查询API，地址为 ${resource}，然后升级SDK。`
  expect(normalizeZhMarkdownTextSpacing(source)).toBe(`查询 API，地址为 ${resource}，然后升级 SDK。`)
})

it('preserves a command preceded by an environment assignment on its own line', () => {
  const command = 'LC_ALL=C git mv 旧File.log 新File.log'
  const source = `调用API前运行：\n${command}\n然后升级SDK。`
  expect(normalizeZhMarkdownTextSpacing(source)).toBe(`调用 API 前运行：\n${command}\n然后升级 SDK。`)
})

it.each([
  ['a URL immediately before a closing fullwidth parenthesis', '（https://example.com/文档SDK）'],
  ['a URL immediately before a closing smart quote', '“https://example.com/文档SDK”']
])('preserves the complete destination when GFM recognizes %s', (_name, linkPhrase) => {
  const source = `查询API${linkPhrase}再升级SDK。`
  expect(normalizeZhMarkdownTextSpacing(source)).toBe(`查询 API${linkPhrase}再升级SDK。`)
})

it('spaces a standalone bracketed prose phrase', () => {
  expect(normalizeZhMarkdownTextSpacing('[查询API，升级SDK]')).toBe('[查询 API，升级 SDK]')
})
