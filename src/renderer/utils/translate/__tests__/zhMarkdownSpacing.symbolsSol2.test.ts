import { describe, expect, it } from 'vitest'

import { parsePostProcessingMarkdown } from '@shared/utils/markdownPostProcessingSource'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('symbol spacing across Markdown and prose boundaries', () => {
  it.each([
    ['查阅C++17规范和C++/C#教程。', '查阅 C++17 规范和 C++/C# 教程。'],
    [String.raw`请\@alice确认。`, String.raw`请 \@alice 确认。`],
    ['查看&#35;123进展。', '查看 &#35;123 进展。'],
    ['达到**90**&percnt;**以后**继续。', '达到 **90**&percnt; **以后**继续。'],
    ['达到[**90**&percnt;](https://example.com)以后。', '达到 [**90**&percnt;](https://example.com) 以后。'],
    ['达到90<em>%</em>以后。', '达到 90<em>%</em> 以后。'],
    ['达到90%**以后**继续。', '达到 90% **以后**继续。'],
    [
      '查看[**@Alice**](https://example.com#alice)以后回复。',
      '查看 [**@Alice**](https://example.com#alice) 以后回复。'
    ],
    ['首付**€20**以后交付。', '首付 **€20** 以后交付。'],
    ['金额$1,200.00起。', '金额 $1,200.00 起。'],
    ['范围5%-10%之间。', '范围 5%-10% 之间。'],
    ['温度-3.5°C左右。', '温度 -3.5°C 左右。'],
    ['联系@alice-张三确认。', '联系 @alice-张三确认。'],
    ['关注#API_教程更新。', '关注 #API_教程更新。']
  ])('formats %s without disrupting its syntax', (source, expected) => {
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
  })

  it('spaces a wrapped handle and an adjacent Chinese link in the first pass', () => {
    const source = '请**@alice**[查看](https://example.com)后回复。'
    const expected = '请 **@alice** [查看](https://example.com)后回复。'
    const output = normalizeZhMarkdownTextSpacing(source)
    expect(output).toBe(normalizeZhMarkdownTextSpacing(output))
    expect(output).toBe(expected)
  })

  it('retains an existing formula next to an escaped currency amount', () => {
    const source = String.raw`价格\$20起，计算$x+1$后继续。`
    const output = normalizeZhMarkdownTextSpacing(source)
    expect(output).toBe(String.raw`价格 \$20 起，计算 $x+1$ 后继续。`)
    expect(parsePostProcessingMarkdown(output).children[0]).toMatchObject({
      children: expect.arrayContaining([expect.objectContaining({ type: 'inlineMath', value: 'x+1' })])
    })
  })
})
