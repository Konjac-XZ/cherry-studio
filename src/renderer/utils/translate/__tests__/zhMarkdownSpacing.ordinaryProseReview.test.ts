import { describe, expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('mixed-script spacing in ordinary Markdown', () => {
  it('spaces a percentage next to Chinese prose while keeping the number and sign together', () => {
    const source = '证明中超过90%的部分并不属于解析数论。'
    const expected = '证明中超过 90% 的部分并不属于解析数论。'

    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
  })

  it('keeps a relative documentation path enclosed in Chinese corner quotes byte-for-byte', () => {
    const path = '安装文档API/快速入门 HTML版.md'
    const source = `查看「${path}」后下载SDK。`

    expect(normalizeZhMarkdownTextSpacing(source)).toBe(`查看「${path}」后下载 SDK。`)
  })

  it('spaces normal prose after a parenthesized Windows document path', () => {
    const path = String.raw`C:\文档API\报告PDF.pdf`
    const source = `请打开（${path}），查看SDK。`

    expect(normalizeZhMarkdownTextSpacing(source)).toBe(`请打开（${path}），查看 SDK。`)
  })

  it('spaces Markdown table cells with supplementary Han while preserving a separate code block', () => {
    const block = '```html\n<div>中文API</div>\n```'
    const source = `| 𠀀API | Cafe\u0301菜单 |\n| --- | --- |\n| SDK版本 | 文档PDF |\n\n${block}`
    const expected = `| 𠀀 API | Cafe\u0301 菜单 |\n| --- | --- |\n| SDK 版本 | 文档 PDF |\n\n${block}`

    const output = normalizeZhMarkdownTextSpacing(source)

    expect(output).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(output)).toBe(expected)
  })
})
