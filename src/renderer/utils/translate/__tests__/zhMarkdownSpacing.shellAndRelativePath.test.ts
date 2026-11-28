import { expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

it('preserves a quoted project-relative path with spaces in its directory name', () => {
  const path = '"docs/中文SDK Guide/参考API.md"'
  const source = `查阅API，文件位于 ${path}，然后更新SDK。`

  expect(normalizeZhMarkdownTextSpacing(source)).toBe(`查阅 API，文件位于 ${path}，然后更新 SDK。`)
})

it('preserves PowerShell arguments on a backtick continuation line', () => {
  const command = ['pwsh -File .\\deploy.ps1 `', '  -Profile 生产API'].join('\n')
  const source = ['发布API：', command, '然后更新SDK。'].join('\n')

  expect(normalizeZhMarkdownTextSpacing(source)).toBe(['发布 API：', command, '然后更新 SDK。'].join('\n'))
})
