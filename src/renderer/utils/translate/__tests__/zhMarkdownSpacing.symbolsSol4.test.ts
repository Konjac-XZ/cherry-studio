import { describe, expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('symbol spacing preserves percentages across source and Markdown boundaries', () => {
  it.each([
    ['回落**-90**%以后。', '回落 **-90**% 以后。'],
    ['回落_-90_%以后。', '回落 _-90_% 以后。'],
    ['比例90&percnt;&#20013;文。', '比例 90&percnt; &#20013;文。'],
    ['比例**90**%&#20013;文。', '比例 **90**% &#20013;文。'],
    ['回落**-90%**以后。', '回落 **-90%** 以后。'],
    ['达到90<em>&percnt;</em>以后。', '达到 90<em>&percnt;</em> 以后。']
  ])('spaces only the outside of %s in a single pass', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)

    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })
})
