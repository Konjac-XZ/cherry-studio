import { expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

it.each([
  ['relative project path', 'docs/中文API.md'],
  ['absolute path', '/tmp/中文API.md'],
  ['home-relative path', '~/下载/中文API.md']
])('preserves the %s after a fullwidth colon', (_description, resource) => {
  const source = `调用API，输入：${resource}，然后升级SDK。`

  expect(normalizeZhMarkdownTextSpacing(source)).toBe(`调用 API，输入：${resource}，然后升级 SDK。`)
})

it.each(['$ rg 中文API .', '$ uv run --project 示例API python main.py'])(
  'preserves the explicit shell command %s',
  (command) => {
    const source = ['查询API，再运行：', command, '最后更新SDK。'].join('\n')
    const expected = ['查询 API，再运行：', command, '最后更新 SDK。'].join('\n')

    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
  }
)
