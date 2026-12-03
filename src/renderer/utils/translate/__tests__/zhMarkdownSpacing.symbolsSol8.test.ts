import { describe, expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('recognizes complete symbol tokens in ordinary prose', () => {
  it.each([
    ['计算比例.5%即可。', '计算比例 .5% 即可。'],
    ['金额€\u00a020左右。', '金额 €\u00a020 左右。'],
    ['购买€**20**后交付。', '购买 €**20** 后交付。'],
    ['关注#build.tools更新。', '关注 #build.tools 更新。'],
    ['请 **@john.doe**确认。', '请 **@john.doe** 确认。']
  ])('spaces only the outside of %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })
})
