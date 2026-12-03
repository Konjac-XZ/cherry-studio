import { describe, expect, it } from 'vitest'

import { parsePostProcessingMarkdown } from '@shared/utils/markdownPostProcessingSource'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('symbol spacing in Markdown messages', () => {
  it('preserves a mailto destination and its query when spacing a mention in the label', () => {
    const destination = 'mailto:alice+dev@example.org?subject=C%2B%2B'
    const result = normalizeZhMarkdownTextSpacing(`请联系[@alice](${destination})确认#123进展。`)

    expect(result).toBe(`请联系 [@alice](${destination}) 确认 #123 进展。`)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
    expect(parsePostProcessingMarkdown(result).children[0]).toMatchObject({
      type: 'paragraph',
      children: expect.arrayContaining([expect.objectContaining({ type: 'link', url: destination })])
    })
  })

  it('spaces quantities in a quoted list while preserving the adjacent display formula', () => {
    const formula = '$$\n折扣率=1-\\frac{实付}{原价}\n$$'
    const source = `> 1. 费率+12.5%封顶。\n> 2. 报价€1,299.50起。\n\n${formula}`
    const expected = `> 1. 费率 +12.5% 封顶。\n> 2. 报价 €1,299.50 起。\n\n${formula}`
    const result = normalizeZhMarkdownTextSpacing(source)

    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
    expect(parsePostProcessingMarkdown(result).children[1]).toMatchObject({
      type: 'math',
      value: '折扣率=1-\\frac{实付}{原价}'
    })
  })
})
