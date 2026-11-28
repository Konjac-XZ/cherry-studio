import { expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

it.each([String.raw`./tmp/My\ 中文SDK.log`, String.raw`/tmp/中文\ 同步SDK.log`])(
  'preserves the complete path when its space is shell-escaped: %s',
  (path) => {
    expect(normalizeZhMarkdownTextSpacing(`查看API，文件是 ${path}，再升级SDK。`)).toBe(
      `查看 API，文件是 ${path}，再升级 SDK。`
    )
  }
)
