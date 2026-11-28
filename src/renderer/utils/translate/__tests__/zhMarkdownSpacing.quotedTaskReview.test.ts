import { expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

it('preserves task checkboxes, quoted continuation lines, link titles and hard breaks together', () => {
  const link = '(https://example.org/catalog?lang=zh "产品API")'
  const source = ['> - [x] 阅读[产品API说明]' + link + '后，启用SDK。  ', '>   接着检查JSON。'].join('\r\n')
  const expected = ['> - [x] 阅读[产品 API 说明]' + link + '后，启用 SDK。  ', '>   接着检查 JSON。'].join('\r\n')
  const output = normalizeZhMarkdownTextSpacing(source)

  expect(output).toBe(expected)
  expect(normalizeZhMarkdownTextSpacing(output)).toBe(expected)
})

it('spaces numeric Han entities between Latin letters inside an explicit link', () => {
  const source = '查看[SDK&#25991;API](https://example.org/doc "中文API")。'
  const expected = '查看 [SDK &#25991; API](https://example.org/doc "中文API")。'

  expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
})
