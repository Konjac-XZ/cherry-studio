import { describe, expect, it } from 'vitest'

import { postProcessAssistantReplyParts } from '@shared/utils/assistantReplyPostProcessing'
import { parsePostProcessingMarkdown } from '@shared/utils/markdownPostProcessingSource'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('emphasis around symbols', () => {
  it.each([
    ['请**@Alice**看看。', '请 **@Alice** 看看。'],
    ['查看**C++**教程。', '查看 **C++** 教程。'],
    ['请@alice_**确认**。', '请 @alice_ **确认**。'],
    ['请**@alice-smith**确认。', '请 **@alice-smith** 确认。'],
    ['关注**#build-tools**动态。', '关注 **#build-tools** 动态。'],
    ['请𠀀**C++**示例。', '请𠀀 **C++** 示例。'],
    ['请 **@john.doe**确认。', '请 **@john.doe** 确认。']
  ])('spaces around the formatted token in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })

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
})

describe('quantities across inline markup', () => {
  it.each([
    ['超过**90%**的部分。', '超过 **90%** 的部分。'],
    ['超过**90**%的部分。', '超过 **90**% 的部分。'],
    ['升到**90&#37;**之后。', '升到 **90&#37;** 之后。'],
    [String.raw`升到**90\%**之后。`, String.raw`升到 **90\%** 之后。`],
    ['升到*90%*之后。', '升到 *90%* 之后。'],
    ['低至**-5℃**左右。', '低至 **-5℃** 左右。'],
    ['升到`90`％之后。', '升到 `90`％ 之后。'],
    ['超过**90**%*以上*才处理。', '超过 **90**% *以上*才处理。'],
    ['达到**90**&percnt;**以后**继续。', '达到 **90**&percnt; **以后**继续。'],
    ['达到90<em>%</em>以后。', '达到 90<em>%</em> 以后。'],
    ['达到90%**以后**继续。', '达到 90% **以后**继续。'],
    ['首付**€20**以后交付。', '首付 **€20** 以后交付。'],
    ['高达90**%**之后。', '高达 90**%** 之后。'],
    ['高达***90%***之后。', '高达 ***90%*** 之后。'],
    ['回落**-90**%以后。', '回落 **-90**% 以后。'],
    ['回落_-90_%以后。', '回落 _-90_% 以后。'],
    ['比例**90**%&#20013;文。', '比例 **90**% &#20013;文。'],
    ['回落**-90%**以后。', '回落 **-90%** 以后。'],
    ['达到90<em>&percnt;</em>以后。', '达到 90<em>&percnt;</em> 以后。'],
    ['超过**90％**后下降。', '超过 **90％** 后下降。'],
    ['购买€**20**后交付。', '购买 €**20** 后交付。']
  ])('keeps the quantity together across markup in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })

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
})

describe('links and references', () => {
  it.each([
    ['超过[90%](https://example.com)的部分。', '超过 [90%](https://example.com) 的部分。'],
    ['请看[账号](https://example.com/@alice#feed)后回复。', '请看[账号](https://example.com/@alice#feed)后回复。'],
    [
      '采用[#release_](https://example.org/tags/release_)标签。',
      '采用 [#release_](https://example.org/tags/release_) 标签。'
    ],
    ['联系[@alice_](https://example.org/alice_)处理。', '联系 [@alice_](https://example.org/alice_) 处理。'],
    ['增长+0.75%后达到[95%](https://example.org/rate#95)。', '增长 +0.75% 后达到 [95%](https://example.org/rate#95)。'],
    ['升到[90%](https://example.com/#90)之后。', '升到 [90%](https://example.com/#90) 之后。'],
    ['达到[**90**&percnt;](https://example.com)以后。', '达到 [**90**&percnt;](https://example.com) 以后。'],
    [
      '查看[**@Alice**](https://example.com#alice)以后回复。',
      '查看 [**@Alice**](https://example.com#alice) 以后回复。'
    ],
    ['涉及[90&nbsp;%](https://example.com/#90)以上。', '涉及 [90&nbsp;%](https://example.com/#90) 以上。']
  ])('spaces the prose around linked content in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })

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

  it('spaces a wrapped handle and an adjacent Chinese link in the first pass', () => {
    const source = '请**@alice**[查看](https://example.com)后回复。'
    const expected = '请 **@alice** [查看](https://example.com)后回复。'
    const output = normalizeZhMarkdownTextSpacing(source)
    expect(output).toBe(normalizeZhMarkdownTextSpacing(output))
    expect(output).toBe(expected)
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

  it('keeps explicit mention labels and reference definitions intact', () => {
    const definition = '[maintainer]: https://example.com/users/alice#profile'
    const source = `请[@Alice][maintainer]确认。\n\n${definition}`
    const expected = `请 [@Alice][maintainer] 确认。\n\n${definition}`
    const result = normalizeZhMarkdownTextSpacing(source)

    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
    expect(parsePostProcessingMarkdown(result).children[0]).toMatchObject({
      type: 'paragraph',
      children: expect.arrayContaining([
        expect.objectContaining({ type: 'linkReference', identifier: 'maintainer', referenceType: 'full' })
      ])
    })
  })
})

describe('literal content and block structure', () => {
  it.each([
    ['计算$x+1$后继续。', '计算 $x+1$ 后继续。'],
    ['写作`C#`开发。', '写作 `C#` 开发。'],
    ['# API更新\n\n采用中文/英文混排。', '# API 更新\n\n采用中文/英文混排。'],
    ['代码`C#中文`见#512。', '代码 `C#中文`见 #512。']
  ])('preserves Markdown syntax in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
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

  it('retains an existing formula next to an escaped currency amount', () => {
    const source = String.raw`价格\$20起，计算$x+1$后继续。`
    const output = normalizeZhMarkdownTextSpacing(source)
    expect(output).toBe(String.raw`价格 \$20 起，计算 $x+1$ 后继续。`)
    expect(parsePostProcessingMarkdown(output).children[0]).toMatchObject({
      children: expect.arrayContaining([expect.objectContaining({ type: 'inlineMath', value: 'x+1' })])
    })
  })

  it('keeps valid symbol edits if a later paragraph fails the Markdown structure check', () => {
    const source = '请**@alice**确认。\n\n金额**$20起。**'
    const expected = '请 **@alice** 确认。\n\n金额**$20起。**'
    const output = normalizeZhMarkdownTextSpacing(source)

    expect(output).toBe(expected)
    expect(parsePostProcessingMarkdown(output).children[0]).toMatchObject({
      children: expect.arrayContaining([
        expect.objectContaining({
          type: 'strong',
          children: [expect.objectContaining({ type: 'text', value: '@alice' })]
        })
      ])
    })
  })

  it('spaces standalone symbols around protected Markdown content', () => {
    const source = '请@alice-smith检查$5+x$、`C++`和[资源](https://example.com/#alice)。'
    const expected = '请 @alice-smith 检查 $5+x$、`C++` 和[资源](https://example.com/#alice)。'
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

describe('shared post-processing entry points', () => {
  it('spaces complete symbols in a Markdown table through the shared consumers', () => {
    const source = '| 分类 | 说明 |\n| --- | --- |\n| 技术 | 支持F#开发 |\n| 费率 | 回落−3.5%之后 |'
    const expected = '| 分类 | 说明 |\n| --- | --- |\n| 技术 | 支持 F# 开发 |\n| 费率 | 回落 −3.5% 之后 |'
    const parts = [{ type: 'text' as const, text: source }]

    expect(postProcessAssistantReplyParts(parts, { zhMarkdownTextSpacing: true }).text).toBe(expected)
    expect(
      applyTranslationPostProcessors(source, {
        enabled: true,
        markdownEnabled: true,
        targetLanguage: 'zh-cn',
        features: {
          enMarkdownStraightQuotes: false,
          zhCnMarkdownSmartQuotes: false,
          zhMarkdownTextSpacing: true
        }
      })
    ).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
  })
})
