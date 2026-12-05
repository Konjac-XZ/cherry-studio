import stringWidth from 'string-width'
import type TurndownService from 'turndown'

const PREFORMATTED_LINE_BLOCKS = new Set([
  'DIV',
  'P',
  'SECTION',
  'ARTICLE',
  'LI',
  'BLOCKQUOTE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6'
])
const PREFORMATTED_IGNORED_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT'])

function codeBlockText(pre: HTMLElement): string {
  const parts: string[] = []
  let sourceLineBreak = false

  function append(node: Node) {
    if (node.nodeType === Node.TEXT_NODE && node.nodeValue) {
      const text = node.nodeValue.replaceAll('\u00a0', ' ')
      const followsBreak = parts.at(-1)?.endsWith('\n') && !sourceLineBreak
      const remainder = followsBreak && text.startsWith('\n') ? text.slice(1) : text
      if (remainder) parts.push(remainder)
      sourceLineBreak = text.endsWith('\n')
      return
    }
    if (node.nodeName === 'BR') {
      parts.push('\n')
      sourceLineBreak = false
      return
    }
    if (PREFORMATTED_IGNORED_TAGS.has(node.nodeName)) return
    if (parts.length && PREFORMATTED_LINE_BLOCKS.has(node.nodeName)) {
      if (!sourceLineBreak) parts.push('\n')
      sourceLineBreak = false
    }
    for (const child of node.childNodes) append(child)
  }

  append(pre)
  const code = parts.join('')
  let start = 0
  let end = code.length
  while (code[start] === '\n') start++
  while (end > start && code[end - 1] === '\n') end--
  return code.slice(start, end)
}

function codeBlockLanguage(pre: HTMLElement): string {
  const code = pre.querySelector('code')
  const classes = [...(code?.classList ?? []), ...pre.classList]
  const language = [
    code?.getAttribute('data-language'),
    code?.getAttribute('data-lang'),
    pre.getAttribute('data-language'),
    pre.getAttribute('data-lang'),
    ...classes.map((name) => name.match(/^(?:language-|lang-)(.+)$/)?.[1])
  ].find((name) => name && /^[a-z\d_+#.-]+$/i.test(name))
  return language ?? ''
}

function codeBlock(pre: HTMLElement): string {
  const code = codeBlockText(pre)
  if (!code) return ''
  let fenceLength = 3
  for (const [run] of code.matchAll(/`+/g)) {
    fenceLength = Math.max(fenceLength, run.length + 1)
  }
  const fence = '`'.repeat(fenceLength)
  return `\n\n${fence}${codeBlockLanguage(pre)}\n${code}\n${fence}\n\n`
}

type TableAlignment = '' | 'left' | 'center' | 'right'

function tableAlignment(cell: HTMLTableCellElement | undefined): TableAlignment {
  const align = cell?.tagName === 'TH' ? cell.style.textAlign : ''
  return align === 'left' || align === 'center' || align === 'right' ? align : ''
}

function tableLine(cells: string[]): string {
  return `| ${cells.join(' | ')} |`
}

function tableRule(width: number, alignment: TableAlignment): string {
  const left = alignment === 'left' || alignment === 'center' ? ':' : ''
  const right = alignment === 'right' || alignment === 'center' ? ':' : ''
  return left + '-'.repeat(width - left.length - right.length) + right
}

function tableCell(text: string, width: number, alignment: TableAlignment): string {
  const padding = Math.max(0, width - stringWidth(text))
  const left = alignment === 'right' ? padding : alignment === 'center' ? Math.ceil(padding / 2) : 0
  return ' '.repeat(left) + text + ' '.repeat(padding - left)
}

function tableMarkdown(table: HTMLTableElement, cellContent: WeakMap<HTMLElement, string>): string {
  const rows = [...table.children]
    .flatMap((section) => Array.from(section.children))
    .filter((row): row is HTMLTableRowElement => row.tagName === 'TR' && (row as HTMLTableRowElement).cells.length > 0)
  const grid = rows.map((row) => [...row.cells].map((cell) => cellContent.get(cell) ?? ''))
  const header = grid[0]
  if (!header) return ''
  if (table.parentElement?.closest('td, th')) return grid.flat().join('  ')
  if (grid.length === 1 && header.length === 1) return `\n\n${header[0]}\n\n`

  const widths: number[] = []
  for (const row of grid) {
    for (let column = 0; column < row.length; column++) {
      row[column] = row[column].replaceAll('|', '\\|')
      widths[column] = Math.max(widths[column] ?? 4, Math.min(60, stringWidth(row[column])))
    }
  }

  const alignments = widths.map((_, column) => tableAlignment(rows[0].cells[column]))
  const heading = tableLine(widths.map((width, column) => tableCell(header[column] ?? '', width, alignments[column])))
  const delimiter = tableLine(widths.map((width, column) => tableRule(width, alignments[column])))
  const body = grid
    .slice(1)
    .map((row) => tableLine(row.map((text, column) => tableCell(text, widths[column], alignments[column]))))
  return `\n\n${[heading, delimiter, ...body].join('\n')}\n\n`
}

export function applyClipboardHtmlBlockRules(service: TurndownService, lineBreak: string): void {
  const cellContent = new WeakMap<HTMLElement, string>()
  service.addRule('clipboardCodeBlock', {
    filter: 'pre',
    replacement: (_content, node) => codeBlock(node)
  })
  service.addRule('clipboardTableCell', {
    filter: ['th', 'td'],
    replacement: (content, node) => {
      cellContent.set(
        node,
        content
          .replaceAll(lineBreak, '\n')
          .trim()
          .split('\n')
          .map((line) => line.trim())
          .join(' ')
      )
      return ''
    }
  })
  service.addRule('clipboardTable', {
    filter: 'table',
    replacement: (_content, node) => tableMarkdown(node as HTMLTableElement, cellContent)
  })
}
