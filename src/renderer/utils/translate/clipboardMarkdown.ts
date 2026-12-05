import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'

export { htmlToTranslateMarkdown } from './clipboardHtmlToMarkdown'

const markdownFormatter = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkStringify, {
  bullet: '-',
  emphasis: '*',
  fences: true,
  strong: '*'
})

export const formatClipboardMarkdown = (markdown: string): string => {
  if (!markdown.trim()) return markdown

  try {
    const root = markdownFormatter.parse(markdown)
    let hasMarkdownSyntax = false
    visit(root, (node) => {
      if (node.type !== 'root' && node.type !== 'paragraph' && node.type !== 'text') hasMarkdownSyntax = true
    })
    return hasMarkdownSyntax ? markdownFormatter.stringify(root).trimEnd() : markdown
  } catch {
    return markdown
  }
}

export const shouldPreferPlainTextCodeBlock = (html: string, plainText: string): boolean => {
  if (!html || !plainText.trim()) return false
  const hasCodeBlockHtml = /<(pre|code)\b/i.test(html) || /md-fences/i.test(html)
  if (!hasCodeBlockHtml) return false
  const normalized = plainText.replace(/\r\n/g, '\n')
  return /```[\s\S]*```/.test(normalized) || /(^|\n)(\t| {2,})\S/.test(normalized)
}

const MARKDOWN_BLOCK_PATTERN = /(^|\n)\s{0,3}(?:#{1,6}\s|>\s?|[-+*]\s|\d+[.)]\s|```|~~~|\|[^\n]+\|)/
const MARKDOWN_ASTERISK_EMPHASIS_PATTERN =
  /(?:\*{3}(?=\S)[^\n]*?\S\*{3}|\*{2}(?=\S)[^\n]*?\S\*{2}|(^|[^*])\*(?=\S)[^*\n]*?\S\*(?!\*))/m
const EDITOR_WRAPPER_TAGS = new Set(['html', 'head', 'meta', 'style', 'body', 'div', 'span', 'br'])

/** Prefer authoritative Markdown text when HTML contains syntax-highlighting wrappers only. */
export const shouldPreferPlainTextClipboard = (html: string, plainText: string): boolean => {
  if (shouldPreferPlainTextCodeBlock(html, plainText)) return true
  const normalizedPlainText = plainText.replace(/\r\n/g, '\n')
  if (
    !html.trim() ||
    (!MARKDOWN_BLOCK_PATTERN.test(normalizedPlainText) && !MARKDOWN_ASTERISK_EMPHASIS_PATTERN.test(normalizedPlainText))
  ) {
    return false
  }

  if (typeof DOMParser !== 'undefined') {
    const document = new DOMParser().parseFromString(html, 'text/html')
    return Array.from(document.querySelectorAll('*')).every((element) =>
      EDITOR_WRAPPER_TAGS.has(element.tagName.toLowerCase())
    )
  }

  const tags = html.match(/<\/?([a-z][\w-]*)\b[^>]*>/gi) ?? []
  return tags.every((tag) => {
    const name = tag.match(/^<\/?([a-z][\w-]*)/i)?.[1]?.toLowerCase()
    return name !== undefined && EDITOR_WRAPPER_TAGS.has(name)
  })
}

export const clipboardFingerprint = (text: string): string => text.trim().replace(/\r\n/g, '\n')
