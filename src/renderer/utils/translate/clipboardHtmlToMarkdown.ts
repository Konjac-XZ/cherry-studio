import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import TurndownService from 'turndown'
import { unified } from 'unified'
import { CONTINUE, SKIP, visit } from 'unist-util-visit'

import { applyClipboardHtmlBlockRules } from './clipboardHtmlBlocks'
import { applyClipboardHtmlLinkRules } from './clipboardHtmlLinks'

const markdownParser = unified().use(remarkParse).use(remarkGfm)
const skippedTags = 'script, style, head, title, noscript, template, iframe, object, svg'
const inlineTags =
  'a, abbr, b, bdi, bdo, cite, code, data, del, dfn, em, i, img, ins, kbd, mark, q, ruby, s, samp, small, span, strike, strong, sub, sup, time, u, var'
const emphasisTags = 'span, b, strong, i, em, s, del, strike'
const maxHtmlSize = 8 * 1024 * 1024

function styleValue(element: HTMLElement, property: string): string {
  const style = element.getAttribute('style')
  if (!style) return ''
  const css = style.replace(/\/\*[\s\S]*?\*\//g, '')
  const declarations = css.matchAll(
    new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([\\w-]+)\\s*!\\s*important\\s*(?=;|$)`, 'gi')
  )
  return Array.from(declarations).at(-1)?.[1].toLowerCase() ?? element.style.getPropertyValue(property).toLowerCase()
}

function prepareHtml(root: DocumentFragment, space: string, tab: string): boolean {
  const preserve = (text: string) => text.replace(/\n+[ \t]?|[ \u00a0]/g, space).replace(/\t/g, tab)
  const pending = [{ node: root as Node, depth: 0, preformatted: false, code: false }]
  let count = 0
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    const { node, depth } = entry
    let { preformatted, code } = entry
    if (depth > 96 || ++count > 250_000) return false
    if (node instanceof HTMLElement) {
      if (node.matches(skippedTags) || (node.matches(emphasisTags) && styleValue(node, 'display') === 'none')) {
        node.remove()
        continue
      }
      code ||= node.matches('pre, code')
      const whiteSpace = styleValue(node, 'white-space')
      if (/^(?:pre(?:-wrap|-line)?|break-spaces)$/.test(whiteSpace)) preformatted = true
      if (/^(?:normal|nowrap|initial)$/.test(whiteSpace)) preformatted = false
    } else if (node.nodeType === Node.TEXT_NODE && node.nodeValue) {
      const original = node.nodeValue
      if (code) node.nodeValue = original.replaceAll('\u00a0', ' ')
      else if (preformatted) node.nodeValue = preserve(original)
      else {
        const prefix = original.match(/^[ \t\n\u00a0]*/)?.[0] ?? ''
        let sibling = node.nextSibling
        while (sibling?.nodeType === Node.COMMENT_NODE) sibling = sibling.nextSibling
        const indent = prefix.slice(prefix.lastIndexOf('\n') + 1)
        if (
          indent &&
          (prefix.length < original.length || (sibling instanceof Element && sibling.matches(inlineTags)))
        ) {
          const content = original.slice(prefix.length)
          let end = content.length
          while (end > 0 && /[ \t\n\u00a0]/.test(content[end - 1])) end--
          node.nodeValue = preserve(indent) + content.slice(0, end) + preserve(content.slice(end).split('\n', 1)[0])
        }
      }
    } else if (node instanceof Element && node.matches(skippedTags)) {
      node.remove()
      continue
    }
    for (let child = node.lastChild; child; child = child.previousSibling) {
      pending.push({ node: child, depth: depth + 1, preformatted, code })
    }
  }
  return true
}

function applyTextRules(service: TurndownService, lineBreak: string, space: string, tab: string): void {
  const listNumbers = new WeakMap<Element, number>()
  const blockMarker = new RegExp(`^([ \\t${space}${tab}]*)([#>+\\-=~]|\\d+[.)](?=[\\s${space}${tab}]|$))`)
  service.escape = (text) =>
    text
      .replace(/[\\*_`[\]]/g, '\\$&')
      .replace(/(?<!\\)[<](?=[!/\p{L}?:][^\n>]*>)/gu, '\\<')
      .replace(/&(?=[a-z\d#]{1,32};)/gi, '\\&')
      .replace(blockMarker, (_, indent: string, marker: string) => `${indent}${marker.slice(0, -1)}\\${marker.at(-1)}`)

  service.addRule('clipboardBreak', { filter: 'br', replacement: () => lineBreak })
  service.addRule('clipboardEmptyParagraph', {
    filter: (node) =>
      node.tagName === 'P' &&
      node.children.length === 1 &&
      node.firstElementChild?.tagName === 'BR' &&
      !node.textContent?.trim(),
    replacement: (content) => content
  })
  service.addRule('clipboardQuote', {
    filter: 'blockquote',
    replacement: (content) =>
      '\n\n' +
      content
        .trim()
        .replaceAll(lineBreak, '\n')
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n') +
      '\n\n'
  })
  service.addRule('clipboardListItem', {
    filter: 'li',
    replacement: (content, node) => {
      const list = node.parentElement
      if (list?.tagName === 'OL' && !listNumbers.has(node)) {
        let number = 1
        for (const item of list.children) {
          if (item.tagName === 'LI') listNumbers.set(item, number++)
        }
      }
      const prefix = list?.tagName === 'OL' ? `${listNumbers.get(node) ?? 1}. ` : '- '
      const indent = ' '.repeat(prefix.length)
      return (
        prefix +
        content
          .replaceAll(lineBreak, '\n')
          .replace(/^\n+|\n+$/g, '')
          .replace(/\n(?!\n|$)/g, `\n${indent}`) +
        '\n'
      )
    }
  })
  service.addRule('clipboardEmphasis', {
    filter: (node) => node.matches(emphasisTags),
    replacement: (content, node) => {
      if (node.closest('pre, code') || node.tagName === 'S') return content
      const weight = styleValue(node, 'font-weight')
      const slant = styleValue(node, 'font-style')
      const bold = weight ? /^(bold|bolder)$/.test(weight) || Number(weight) >= 600 : node.matches('b, strong')
      const italic = slant ? /^(italic|oblique)$/.test(slant) : node.matches('i, em')
      const mark = node.matches('del, strike') ? '~~' : '*'.repeat(Number(bold) * 2 + Number(italic))
      if (!mark) return content
      const whitespace = (char: string) => char === space || char === tab || /\s/.test(char)
      const characters = [...content]
      const start = characters.findIndex((char) => !whitespace(char))
      if (start < 0) return content
      const end = characters.findLastIndex((char) => !whitespace(char)) + 1
      return (
        characters.slice(0, start).join('') +
        mark +
        characters.slice(start, end).join('') +
        mark +
        characters.slice(end).join('')
      )
    }
  })
}

function normalizeMarkdown(markdown: string, lineBreak: string, space: string, tab: string): string {
  const source = markdown.replaceAll(lineBreak, '\n')
  if (!source.includes('\\') && !source.includes('`') && !source.includes(space) && !source.includes(tab)) return source
  const edits: Array<{ start: number; end: number; text: string }> = []
  const decodeWhitespace = (value: string) => value.replaceAll(space, ' ').replaceAll(tab, '\t')
  const tree = markdownParser.parse(source)
  visit(tree, (node, _index, parent) => {
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (start === undefined || end === undefined) return CONTINUE
    const raw = source.slice(start, end)
    if (node.type === 'paragraph') {
      const prefix = source.slice(source.lastIndexOf('\n', start - 1) + 1, start)
      const code = raw.match(/^\\?`([^`\n]+)\\?`$/)?.[1]
      if (code && /^(?: *> ?)*$/.test(prefix) && parent?.type !== 'listItem') {
        const fence = '```'
        edits.push({ start, end, text: `${fence}\n${prefix}${code.replace(/\\$/, '')}\n${prefix}${fence}` })
        return SKIP
      }
      if (raw.startsWith(tab) || raw.startsWith(space.repeat(4))) {
        if (start > 0 || tree.children.length > 1) edits.push({ start, end: start, text: '\u200b' })
      }
    }
    if (node.type === 'text' && parent?.type !== 'link' && parent?.type !== 'emphasis' && parent?.type !== 'strong') {
      const unescaped = raw.replace(/\\([\\*_`[\]])/g, (match, marker: string, offset: number) => {
        const next = offset + match.length
        if (
          marker === '\\' &&
          (parent?.type === 'tableCell' || (next === raw.length && /[`!*_~[\]]/.test(source[end] ?? '')))
        )
          return match
        const startsBlock =
          marker === '`'
            ? raw.startsWith('\\`\\`', next)
            : (marker === '*' || marker === '_') &&
              (next === raw.length || /\s/.test(raw[next]) || raw.startsWith(space, next) || raw.startsWith(tab, next))
        if (startsBlock) {
          const position = start + offset
          const before = decodeWhitespace(source.slice(source.lastIndexOf('\n', position - 1) + 1, position))
          if (/^(?:[ \t]*(?:>|[-+*]|\d+[.)]) ?)*[ \t]*$/.test(before)) return match
        }
        return marker
      })
      if (unescaped !== raw) edits.push({ start, end, text: unescaped })
    }
    return CONTINUE
  })
  let result = ''
  let previous = 0
  for (const edit of edits) {
    result += source.slice(previous, edit.start) + edit.text
    previous = edit.end
  }
  return decodeWhitespace(result + source.slice(previous))
}

export function htmlToTranslateMarkdown(html: string): string {
  if (!html || html.length > maxHtmlSize || html.split('<', 50_002).length > 50_001) return ''
  if (!html.trim() || new TextEncoder().encode(html).length > maxHtmlSize) return ''
  const template = document.createElement('template')
  template.innerHTML = html
  // Choose placeholders absent from the parsed text as well as the raw HTML.
  const input = html + template.content.textContent
  const used = new Set(input.match(/[\uE000-\uF8FF]/g))
  const markers: string[] = []
  for (let code = 0xe000; code <= 0xf8ff && markers.length < 3; code++) {
    const char = String.fromCharCode(code)
    if (!used.has(char)) markers.push(char)
  }
  if (markers.length !== 3) return ''
  const [lineBreak, space, tab] = markers
  const sourceUrl = template.content.querySelector('base[href]')?.getAttribute('href') ?? ''
  if (!prepareHtml(template.content, space, tab)) return ''

  const service = new TurndownService({
    bulletListMarker: '-',
    headingStyle: 'atx',
    hr: '------',
    preformattedCode: true
  })
  applyTextRules(service, lineBreak, space, tab)
  applyClipboardHtmlBlockRules(service, lineBreak)
  applyClipboardHtmlLinkRules(service, sourceUrl, lineBreak)
  return normalizeMarkdown(service.turndown(template.content), lineBreak, space, tab)
}
