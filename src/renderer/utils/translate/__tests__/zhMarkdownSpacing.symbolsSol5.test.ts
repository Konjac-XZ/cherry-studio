import { describe, expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('escaped and encoded spellings of complete symbols', () => {
  it.each([
    [String.raw`用C\+\+开发。`, String.raw`用 C\+\+ 开发。`],
    ['用C&plus;&plus;开发。', '用 C&plus;&plus; 开发。'],
    [String.raw`温度\-5℃左右。`, String.raw`温度 \-5℃ 左右。`],
    ['温度&minus;5℃左右。', '温度 &minus;5℃ 左右。'],
    ['起价&yen;20，另付&euro;5或&pound;4。', '起价 &yen;20，另付 &euro;5 或 &pound;4。'],
    ['超过**90％**后下降。', '超过 **90％** 后下降。'],
    ['旋转90&deg;之后。', '旋转 90&deg; 之后。'],
    ['关注&num;中文API话题。', '关注 &num;中文API话题。']
  ])('spaces %s at the whole token boundary', (source, expected) => {
    const actual = normalizeZhMarkdownTextSpacing(source)
    expect(actual).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(actual)).toBe(actual)
  })

  it('spaces standalone symbols around protected Markdown content', () => {
    const source = '请@alice-smith检查$5+x$、`C++`和[资源](https://example.com/#alice)。'
    const expected = '请 @alice-smith 检查 $5+x$、`C++` 和[资源](https://example.com/#alice)。'
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
  })
})
