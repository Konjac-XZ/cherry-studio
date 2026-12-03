import { describe, expect, it } from 'vitest'

import { parsePostProcessingMarkdown } from '@shared/utils/markdownPostProcessingSource'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('independent symbol spacing review', () => {
  it.each([
    ['请@alice-smith确认。', '请 @alice-smith 确认。'],
    ['关注#build-tools动态。', '关注 #build-tools 动态。'],
    ['请**@alice-smith**确认。', '请 **@alice-smith** 确认。'],
    ['关注**#build-tools**动态。', '关注 **#build-tools** 动态。'],
    ['升到**90&#37;**之后。', '升到 **90&#37;** 之后。'],
    [String.raw`升到**90\%**之后。`, String.raw`升到 **90\%** 之后。`],
    ['升到*90%*之后。', '升到 *90%* 之后。'],
    ['收益率+5&#37;以后回落。', '收益率 +5&#37; 以后回落。'],
    ['收益率-5.5&percnt;以后回升。', '收益率 -5.5&percnt; 以后回升。'],
    ['低至**-5℃**左右。', '低至 **-5℃** 左右。'],
    [String.raw`报价\$20起。`, String.raw`报价 \$20 起。`],
    ['报价&#36;20起。', '报价 &#36;20 起。'],
    ['启动资金￥-5万元。', '启动资金 ￥-5 万元。'],
    ['升到[90%](https://example.com/#90)之后。', '升到 [90%](https://example.com/#90) 之后。'],
    ['升到`90`％之后。', '升到 `90`％ 之后。'],
    ['超过**90**%*以上*才处理。', '超过 **90**% *以上*才处理。'],
    ['请𠀀**C++**示例。', '请𠀀 **C++** 示例。']
  ])('formats %s without loss', (source, expected) => {
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
  })

  it('keeps percentage glyphs and formulas in their original Markdown nodes', () => {
    const source = '到达[90&percnt;](https://example.com/#90)以后，计算$5+x$后继续。'
    const output = normalizeZhMarkdownTextSpacing(source)
    expect(output).toBe('到达 [90&percnt;](https://example.com/#90) 以后，计算 $5+x$ 后继续。')
    expect(parsePostProcessingMarkdown(output).children[0]).toMatchObject({
      children: expect.arrayContaining([
        expect.objectContaining({ type: 'link', url: 'https://example.com/#90' }),
        expect.objectContaining({ type: 'inlineMath', value: '5+x' })
      ])
    })
  })

  it('processes long digit data without a slow escaped-percent scan', () => {
    const digits = '7'.repeat(40_000)
    const start = performance.now()
    expect(normalizeZhMarkdownTextSpacing(`校验值${digits}结束。`)).toBe(`校验值 ${digits} 结束。`)
    expect(performance.now() - start).toBeLessThan(750)
  })
})
