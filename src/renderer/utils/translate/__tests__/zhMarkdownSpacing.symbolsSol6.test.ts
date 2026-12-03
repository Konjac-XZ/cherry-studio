import { describe, expect, it } from 'vitest'

import { parsePostProcessingMarkdown } from '@shared/utils/markdownPostProcessingSource'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('ordinary symbol forms in Markdown prose', () => {
  it.each([
    ['关注**#中文**API。', '关注 **#中文** API。'],
    ['询问**@张三**Alice说法。', '询问 **@张三** Alice 说法。']
  ])('separates the complete formatted social token in %s in one pass', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
    expect(parsePostProcessingMarkdown(result).children[0]).toMatchObject({
      type: 'paragraph',
      children: expect.arrayContaining([expect.objectContaining({ type: 'strong' })])
    })
  })

  it.each([
    ['比例为90&nbsp;%以上。', '比例为 90&nbsp;% 以上。'],
    ['比例为90\u202f%以后。', '比例为 90\u202f% 以后。'],
    ['涉及[90&nbsp;%](https://example.com/#90)以上。', '涉及 [90&nbsp;%](https://example.com/#90) 以上。']
  ])('keeps the internal percentage separator and spaces the outside of %s', (source, expected) => {
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
  })

  it.each([
    ['标价200€左右。', '标价 200€ 左右。'],
    ['报价＄20元。', '报价 ＄20 元。'],
    ['标价₩5000入手。', '标价 ₩5000 入手。']
  ])('spaces the whole unambiguous currency amount in %s', (source, expected) => {
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
  })

  it('preserves code, formula, and link destination bytes alongside symbols', () => {
    const source = '比例90&#37;以后，核对`x90%中文@Alice`、公式$5+x$和[资源](https://example.com/a90%25#@Alice)。'
    const expected =
      '比例 90&#37; 以后，核对 `x90%中文@Alice`、公式 $5+x$ 和[资源](https://example.com/a90%25#@Alice)。'
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
    expect(parsePostProcessingMarkdown(expected).children[0]).toMatchObject({
      type: 'paragraph',
      children: expect.arrayContaining([
        expect.objectContaining({ type: 'inlineCode', value: 'x90%中文@Alice' }),
        expect.objectContaining({ type: 'inlineMath', value: '5+x' }),
        expect.objectContaining({ type: 'link', url: 'https://example.com/a90%25#@Alice' })
      ])
    })
  })
})
