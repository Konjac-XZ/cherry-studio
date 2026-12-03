import { describe, expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('symbol spacing in prose with explicit source boundaries', () => {
  it.each([
    ['请@alice_**确认**。', '请 @alice_ **确认**。'],
    [
      '采用[#release_](https://example.org/tags/release_)标签。',
      '采用 [#release_](https://example.org/tags/release_) 标签。'
    ],
    ['联系[@alice_](https://example.org/alice_)处理。', '联系 [@alice_](https://example.org/alice_) 处理。'],
    ['代码`C#中文`见#512。', '代码 `C#中文`见 #512。'],
    ['增长+0.75%后达到[95%](https://example.org/rate#95)。', '增长 +0.75% 后达到 [95%](https://example.org/rate#95)。']
  ])('preserves complete tokens in %s', (source, expected) => {
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
  })
})
