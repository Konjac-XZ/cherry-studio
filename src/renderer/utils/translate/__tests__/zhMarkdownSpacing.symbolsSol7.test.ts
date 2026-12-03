import { describe, expect, it } from 'vitest'

import { parsePostProcessingMarkdown } from '@shared/utils/markdownPostProcessingSource'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('complete symbol tokens at Markdown boundaries', () => {
  it.each([
    ['达到**90** %以后。', '达到 **90** % 以后。'],
    ['达到**90**&nbsp;%以后。', '达到 **90**&nbsp;% 以后。']
  ])('preserves the internal percentage separator in %s', (source, expected) => {
    expect(parsePostProcessingMarkdown(source).children[0]).toMatchObject({
      type: 'paragraph',
      children: expect.arrayContaining([expect.objectContaining({ type: 'strong' })])
    })
    const spaced = normalizeZhMarkdownTextSpacing(source)
    expect(spaced).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(spaced)).toBe(spaced)
  })

  it('uses a link label to recognize the end of a Chinese mention', () => {
    const url = 'https://example.com/users/3'
    const source = `请[@张三](${url})确认。`
    const spaced = normalizeZhMarkdownTextSpacing(source)

    expect(spaced).toBe(`请 [@张三](${url}) 确认。`)
    expect(normalizeZhMarkdownTextSpacing(spaced)).toBe(spaced)
    expect(parsePostProcessingMarkdown(spaced).children[0]).toMatchObject({
      type: 'paragraph',
      children: expect.arrayContaining([expect.objectContaining({ type: 'link', url })])
    })
  })

  it('spaces the outside of a percentage written with a linked number', () => {
    const source = '折扣[90](https://example.com/90)%后恢复。'
    const expected = '折扣 [90](https://example.com/90)% 后恢复。'

    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
  })
})
