import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type * as CherryStudioUi from '@cherrystudio/ui'
import { applyTranslationPostProcessors } from '@shared/utils/translationPostProcessors'

import TranslateOutputPane from '../TranslateOutputPane'

const mocks = vi.hoisted(() => ({
  captureImage: vi.fn(),
  codeViewer: vi.fn(),
  copyImage: vi.fn(),
  t: vi.fn((key: string) => key)
}))

vi.mock('react-i18next', () => ({
  initReactI18next: {
    type: '3rdParty',
    init: vi.fn()
  },
  useTranslation: () => ({ t: mocks.t })
}))

vi.mock('@renderer/utils/style', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ')
}))

vi.mock('@renderer/hooks/useCodeStyle', () => ({
  useCmTheme: () => 'light',
  useCodeStyle: () => ({ isCodeThemeDark: false })
}))

vi.mock('@renderer/components/CodeViewer', () => ({
  default: (props: { value: string; wrapped: boolean }) => {
    mocks.codeViewer(props)
    return <pre data-wrapped={props.wrapped}>{props.value}</pre>
  }
}))

vi.mock('@renderer/services/ExportService', () => ({
  exportService: { captureScrollableAsDataUrl: mocks.captureImage }
}))

vi.mock('@renderer/utils/image', () => ({
  copyImageToClipboard: mocks.copyImage
}))

vi.mock('@cherrystudio/ui', async (importOriginal) => importOriginal<typeof CherryStudioUi>())

const baseProps = () => ({
  translatedContent: '',
  enableMarkdown: false,
  translating: false,
  copied: false,
  onCopy: vi.fn(),
  onScroll: vi.fn()
})

describe('TranslateOutputPane', () => {
  it('shows the V1 placeholder while the output is empty', () => {
    render(<TranslateOutputPane {...baseProps()} />)

    expect(screen.getByText('translate.output.placeholder')).toBeInTheDocument()
  })

  it('shows translated content with its word and token counter', () => {
    const props = baseProps()
    props.translatedContent = 'partial output'

    render(<TranslateOutputPane {...props} wordCount={2} tokenCount={7} />)

    expect(screen.getByText('partial output')).toBeInTheDocument()
    expect(screen.getByText('2 translate.counter.words / 7 translate.counter.tokens')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'common.copy' })).toBeEnabled()
  })

  it('copies the completed formatted translation as an image without the pane controls', async () => {
    const imageData = 'data:image/png;base64,translation'
    mocks.captureImage.mockResolvedValue(imageData)
    mocks.copyImage.mockResolvedValue(undefined)
    const props = { ...baseProps(), translatedContent: '## Formatted translation', enableMarkdown: true }
    const { rerender } = render(<TranslateOutputPane {...props} translating />)
    expect(screen.getByRole('button', { name: 'preview.copy.image' })).toBeDisabled()

    rerender(<TranslateOutputPane {...props} />)
    const copyImage = screen.getByRole('button', { name: 'preview.copy.image' })
    fireEvent.click(copyImage)

    await waitFor(() => expect(mocks.copyImage).toHaveBeenCalledWith(imageData))
    const [captureRef, backdropToken] = mocks.captureImage.mock.calls[0]
    expect(backdropToken).toBe('--card')
    expect(captureRef.current).toContainElement(screen.getByRole('heading', { name: 'Formatted translation' }))
    expect(captureRef.current).not.toContainElement(copyImage)
  })

  it('shows the processing indicator while waiting for output', () => {
    const props = baseProps()
    props.translating = true

    render(<TranslateOutputPane {...props} />)

    expect(screen.getByText('translate.processing')).toBeInTheDocument()
  })

  it('renders Markdown and LaTeX delimiters through KaTeX', () => {
    const props = baseProps()
    props.enableMarkdown = true
    props.translatedContent = ['Inline $x^2$ and \\(y^2\\).', '', '$$', 'z^2', '$$', '', '\\[', 'w^2', '\\]'].join('\n')

    const { container, rerender } = render(<TranslateOutputPane {...props} />)

    expect(container.querySelector('[data-ui~="translate.output"] .markdown')).not.toBeNull()
    expect(container.querySelector('.markdown')?.closest('.overflow-x-auto')).not.toBeNull()
    expect(container.querySelectorAll('.katex')).toHaveLength(4)
    expect(container.querySelectorAll('.katex-display')).toHaveLength(2)
    expect(container.querySelector('.katex-error')).toBeNull()

    props.enableMarkdown = false
    rerender(<TranslateOutputPane {...props} />)
    expect(container.querySelector('.katex')).toBeNull()
    expect(screen.getByText(/Inline \$x\^2\$/)).toBeInTheDocument()
  })

  it('renders Markdown tables without Streamdown action chrome', () => {
    const props = baseProps()
    props.enableMarkdown = true
    props.translatedContent = '| Name | Value |\n| --- | --- |\n| Alpha | 1 |'

    const { container } = render(<TranslateOutputPane {...props} />)

    expect(screen.getByRole('table')).toBeInTheDocument()
    expect(container.querySelector('.markdown [data-streamdown="table-wrapper"]')).toBeNull()
    expect(container.querySelector('.markdown button')).toBeNull()
  })

  it.each([
    '查看API，[中文SDK](https://example.com/releases)中文版SDK。',
    '查看API，**https://example.com/releases**中文版SDK。'
  ])('preserves the link copied from the rendered translation for %s', async (source) => {
    const processed = applyTranslationPostProcessors(source, {
      enabled: true,
      markdownEnabled: true,
      targetLanguage: 'zh-cn',
      features: { enMarkdownStraightQuotes: false, zhCnMarkdownSmartQuotes: false, zhMarkdownTextSpacing: true }
    })
    const user = userEvent.setup()
    const copyRenderedLink = async () => {
      await user.click(screen.getByRole('button', { name: /^(?:中文 ?SDK|https:\/\/example\.com\/releases)/ }))
      await user.click(screen.getByRole('button', { name: 'Copy link' }))
      const destination = await navigator.clipboard.readText()
      await user.click(screen.getByTitle('Close'))
      return destination
    }

    const { unmount } = render(<TranslateOutputPane {...baseProps()} translatedContent={source} enableMarkdown />)
    const originalDestination = await copyRenderedLink()
    expect(originalDestination).toMatch(/^https:\/\/example\.com\/releases/)
    expect(processed).toContain('查看 API')
    expect(processed).toContain('中文版 SDK')
    unmount()

    render(<TranslateOutputPane {...baseProps()} translatedContent={processed} enableMarkdown />)
    expect(await copyRenderedLink()).toBe(originalDestination)
  })

  it('copies the exact encoded destination of a spaced translation link beside inline code', async () => {
    const destination = 'https://example.com/%E4%B8%AD%E6%96%87SDK?channel=%E6%B5%8B%E8%AF%95API#v2'
    const source = `下载API，[中文SDK](${destination} "中文SDK标题")，运行\`示例API()\`。`
    const processed = applyTranslationPostProcessors(source, {
      enabled: true,
      markdownEnabled: true,
      targetLanguage: 'zh-cn',
      features: { enMarkdownStraightQuotes: false, zhCnMarkdownSmartQuotes: true, zhMarkdownTextSpacing: true }
    })
    const user = userEvent.setup()

    render(<TranslateOutputPane {...baseProps()} translatedContent={processed} enableMarkdown />)

    expect(screen.getByText(/下载 API/)).toBeInTheDocument()
    expect(screen.getByText('示例API()')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '中文 SDK' }))
    await user.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(await navigator.clipboard.readText()).toBe(destination)
  })

  it.each([
    { language: 'text', source: 'A very long translated line' },
    { language: 'latex', source: String.raw`\section{A very long translated line}` }
  ])('toggles wrapping for $language source code', async ({ language, source }) => {
    const user = userEvent.setup()
    const props = baseProps()
    props.enableMarkdown = true
    props.translatedContent = ['```' + language, source, '```'].join('\n')

    const { container } = render(<TranslateOutputPane {...props} />)

    if (language === 'latex') {
      expect(screen.queryByRole('button', { name: 'code_block.wrap.off' })).not.toBeInTheDocument()
      await user.click(await screen.findByRole('button', { name: 'preview.source' }))
      await user.click(screen.getByRole('button', { name: 'code_block.more' }))
    }

    const unwrapButton = await screen.findByRole('button', { name: 'code_block.wrap.off' })
    expect(screen.getByText(source)).toBeInTheDocument()
    expect(container.querySelector('pre')).toHaveAttribute('data-wrapped', 'true')

    await user.click(unwrapButton)

    const wrapButton = screen.getByRole('button', { name: 'code_block.wrap.on' })
    expect(container.querySelector('pre')).toHaveAttribute('data-wrapped', 'false')

    await user.click(wrapButton)

    expect(screen.getByRole('button', { name: 'code_block.wrap.off' })).toBeInTheDocument()
    expect(container.querySelector('pre')).toHaveAttribute('data-wrapped', 'true')
  })
  it('shows completed structured JSON ahead of Markdown when explicitly enabled', () => {
    const props = baseProps()
    props.translatedContent = '{"message":"line 1\\nline 2"}'
    props.enableMarkdown = true

    const { container } = render(
      <TranslateOutputPane
        {...props}
        enableJsonStructure
        jsonStructureCopyBlankLineBetweenRows={false}
        jsonStructureCopySeparator="colon-space"
      />
    )

    expect(screen.getByTestId('json-structure-view')).toBeInTheDocument()
    expect(container.querySelector('.katex')).toBeNull()
  })

  it('keeps rendering streaming JSON as text until translation completes', () => {
    const props = baseProps()
    props.translatedContent = '{"value":1}'
    props.translating = true

    render(<TranslateOutputPane {...props} enableJsonStructure />)

    expect(screen.queryByTestId('json-structure-view')).not.toBeInTheDocument()
    expect(screen.getByText('{"value":1}')).toBeInTheDocument()
  })

  it('lets the structured JSON view own selection copying and its native fallback', () => {
    render(
      <TranslateOutputPane
        {...baseProps()}
        translatedContent='{"规则描述":"规则内容","偏差描述":"偏差内容"}'
        enableMarkdown
        enableJsonStructure
        jsonStructureCopyBlankLineBetweenRows
        jsonStructureCopySeparator="chinese-colon-newline"
      />
    )
    const jsonView = screen.getByTestId('json-structure-view')
    const value = screen.getByText('规则内容')
    const selection = window.getSelection()!
    const range = document.createRange()
    const setData = vi.fn()
    const selectionText = vi
      .spyOn(selection, 'toString')
      .mockReturnValueOnce('规则描述\n:\n规则内容\n偏差描述\n:\n偏差内容')

    try {
      range.selectNodeContents(jsonView)
      selection.removeAllRanges()
      selection.addRange(range)

      expect(fireEvent.copy(value, { clipboardData: { setData } })).toBe(false)
      expect(setData.mock.calls).toEqual([['text/plain', '规则描述：\n规则内容\n\n偏差描述：\n偏差内容']])

      range.selectNodeContents(value)
      setData.mockClear()
      expect(fireEvent.copy(value, { clipboardData: { setData } })).toBe(true)
      expect(setData).not.toHaveBeenCalled()
    } finally {
      selectionText.mockRestore()
      selection.removeAllRanges()
    }
  })

  it('copies a manual body-text selection as semantic HTML', () => {
    const props = baseProps()
    props.enableMarkdown = true
    props.translatedContent = 'Ordinary **emphasized** body text.'
    render(<TranslateOutputPane {...props} />)
    const body = screen.getByText('emphasized')
    const range = document.createRange()
    range.selectNodeContents(body)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    const data = new Map<string, string>()
    const event = new Event('copy', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', {
      value: { setData: (type: string, value: string) => data.set(type, value) }
    })
    fireEvent(body, event)
    selection.removeAllRanges()
    expect(data.get('text/plain')).toBe('emphasized')
    const html = document.createElement('div')
    html.innerHTML = data.get('text/html') ?? ''
    expect(html.querySelector('p strong')?.textContent).toBe('emphasized')
    expect(html.querySelector('h1, [style], [class], [data-streamdown]')).toBeNull()
  })
})
