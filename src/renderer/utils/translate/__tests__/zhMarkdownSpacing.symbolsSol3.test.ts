import { describe, expect, it } from 'vitest'

import { parsePostProcessingMarkdown } from '@shared/utils/markdownPostProcessingSource'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('symbol spacing around complete prose tokens', () => {
  it.each([
    ['温度−.5°C左右。', '温度 −.5°C 左右。'],
    [String.raw`用C\#写代码。`, String.raw`用 C\# 写代码。`],
    ['用C&#35;写代码。', '用 C&#35; 写代码。'],
    ['高达90&#xFF05;之后。', '高达 90&#xFF05; 之后。'],
    ['高达90**%**之后。', '高达 90**%** 之后。'],
    ['高达***90%***之后。', '高达 ***90%*** 之后。'],
    ['请@cafe\u0301确认。', '请 @cafe\u0301 确认。'],
    ['关注#中文.API恢复。', '关注 #中文.API恢复。']
  ])('spaces the outer boundaries of %s', (source, expected) => {
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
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
})
