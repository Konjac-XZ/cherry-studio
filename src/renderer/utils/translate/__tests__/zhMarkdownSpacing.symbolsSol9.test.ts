import { describe, expect, it } from 'vitest'

import { postProcessAssistantReplyParts } from '@shared/utils/assistantReplyPostProcessing'
import { parsePostProcessingMarkdown } from '@shared/utils/markdownPostProcessingSource'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'
import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('whole symbol spacing in common Markdown containers', () => {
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
