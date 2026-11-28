import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import { unified } from 'unified'

import { remarkHtmlArtifact } from './remarkHtmlArtifact'
import { remarkLatexMath } from './remarkLatexMath'
import { remarkLiteralAutolinkFix } from './remarkLiteralAutolinkFix'

export type MarkdownSourceNode = {
  type?: string
  value?: string
  url?: string
  referenceType?: string
  position?: {
    start?: { offset?: number }
    end?: { offset?: number }
  }
  children?: MarkdownSourceNode[]
}

export type SourceRange = { start: number; end: number }

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkLiteralAutolinkFix, { keepTextOffsets: true })
  .use(remarkLatexMath)
  .use(remarkHtmlArtifact)
  .freeze()
const TERMINAL_PROMPT = String.raw`(?:[$%❯][\t ]+(?=[^\s]*[a-zA-Z._/~])|[\w.-]+@[\w.-]+:[^$#\r\n]*[$#][\t ]*(?=\S)|(?:[Pp][Ss](?:[\t ]+[^>\r\n]+)?|[a-zA-Z]:[\\/][^>\r\n]*)>[\t ]*(?=\S))`
const KNOWN_COMMAND = String.raw`(?:[>#][\t ]*)?(?:[a-zA-Z_]\w*=(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s"']+)?[\t ]+)*(?:pnpm|npm|yarn|git|node|python3?|uvx?|rg|docker|make|bash|sh|pwsh|powershell|curl|wget|cd|ls|cat|echo|printf|cp|mv|rm|mkdir|touch|chmod)(?=[\t ]|$)`
const SHELL_COMMAND_PATTERN = new RegExp(String.raw`^[\t ]*(?:${TERMINAL_PROMPT}|${KNOWN_COMMAND})[^\r\n]*`, 'gmu')
const PATH_START = String.raw`(?:(?:[a-z]:)?[\\/]|(?:\.\.?|~|[\p{L}\p{M}\p{N}._-]+)[\\/])`
const QUOTED_PATH_PATTERN = new RegExp(
  String.raw`"${PATH_START}[^"\r\n]+"|'${PATH_START}[^'\r\n]+'|“${PATH_START}[^”\r\n]+”|‘${PATH_START}[^’\r\n]+’|「${PATH_START}[^」\r\n]+」|『${PATH_START}[^』\r\n]+』`,
  'giu'
)
const URL_PREFIX = /(?<![a-z\d+.-])[a-z][a-z\d+.-]*:\/\/|\b(?:mailto:|www\.)/giu
const URL_SEPARATOR = /[\s<>"、。，：；！？]/u
const RESOURCE_BRACKETS = new Map([
  ['(', ')'],
  ['[', ']'],
  ['（', '）'],
  ['“', '”'],
  ['‘', '’'],
  ['「', '」'],
  ['『', '』'],
  ['【', '】']
])
const RESOURCE_CLOSERS = new Map(Array.from(RESOURCE_BRACKETS, ([opening, closing]) => [closing, opening]))
const QUOTE_CONTAINER_PREFIX = /^[\t ]*(?:>[\t ]?)+/gmu

type JsonCandidate = SourceRange & { closing: string; children: JsonCandidate[] }

export function parsePostProcessingMarkdown(source: string) {
  return parser.runSync(parser.parse(source), source)
}

export function decodeMarkdownCharacterReference(source: string): string {
  const node = parser.parse(source).children[0]
  return node?.type === 'paragraph' && node.children[0]?.type === 'text' ? node.children[0].value : source
}

export function detectLeadingFrontmatterRanges(source: string): SourceRange[] {
  const opening = /^\uFEFF?(---|\+\+\+)[\t ]*(?:\r\n?|\n)/u.exec(source)
  if (!opening) return []

  const closing = opening[1] === '---' ? /^(?:---|\.\.\.)[\t ]*$/gmu : /^\+\+\+[\t ]*$/gmu
  closing.lastIndex = opening[0].length
  const match = closing.exec(source)
  return match ? [{ start: 0, end: match.index + match[0].length }] : []
}

function findInlineJsonRanges(source: string, excludedStarts: SourceRange[]): SourceRange[] {
  // Container markers occupy source offsets but are not part of a quoted payload.
  source = maskQuotePrefixes(source)
  const ranges: SourceRange[] = []
  const starts = /\{(?=\s*")|\[(?=\s*["[{\dtnf-])/gu
  let excludedIndex = 0
  for (let opening = starts.exec(source); opening; opening = starts.exec(source)) {
    while (excludedIndex < excludedStarts.length && excludedStarts[excludedIndex].end <= opening.index) excludedIndex++
    const excluded = excludedStarts[excludedIndex]
    if (excluded && excluded.start <= opening.index) continue
    if (isEscaped(source, opening.index)) continue
    const top = { start: opening.index, end: 0, closing: opening[0] === '{' ? '}' : ']', children: [] }
    const stack: JsonCandidate[] = [top]
    let inString = false
    let cursor = starts.lastIndex
    for (; cursor < source.length; cursor++) {
      const character = source[cursor]
      if (inString && character === '\\') {
        cursor++
      } else if (character === '"') {
        inString = !inString
      } else if (!inString && (character === '{' || character === '[')) {
        const candidate = { start: cursor, end: 0, closing: character === '{' ? '}' : ']', children: [] }
        stack[stack.length - 1].children.push(candidate)
        stack.push(candidate)
      } else if (!inString && (character === '}' || character === ']')) {
        const candidate = stack.pop()!
        if (candidate.closing !== character) break
        candidate.end = cursor + 1
        if (stack.length === 0) break
      } else if (!inString && !/[\s\d:,.+\-eEtrufalsn]/u.test(character)) {
        break
      }
    }
    starts.lastIndex = cursor + 1

    const pending: JsonCandidate[] = [top]
    while (pending.length > 0) {
      const candidate = pending.pop()!
      const { start, end, closing, children } = candidate
      if (end && closing === ']' && (source[end] === '(' || source[end] === '[')) continue
      if (end && isJsonContainerText(source.slice(start, end))) {
        ranges.push({ start, end })
      } else {
        for (let index = children.length - 1; index >= 0; index--) pending.push(children[index])
      }
    }
  }
  return ranges
}

export function findBareUrlRanges(source: string): SourceRange[] {
  const prefixes = new RegExp(URL_PREFIX)
  const ranges: SourceRange[] = []
  for (let prefix = prefixes.exec(source); prefix; prefix = prefixes.exec(source)) {
    const end = scanResourceEnd(source, prefixes.lastIndex, source.length)
    ranges.push({ start: prefix.index, end })
    prefixes.lastIndex = end
  }
  return ranges
}

export function scanResourceEnd(source: string, start: number, limit: number, escapedPath = false): number {
  const balances = new Map<string, number>()
  let end = start
  for (; end < limit; end++) {
    const character = source[end]
    if (escapedPath && character === '\\' && end + 1 < limit) {
      end++
      continue
    }
    if (URL_SEPARATOR.test(character)) break
    if (RESOURCE_BRACKETS.has(character)) balances.set(character, (balances.get(character) ?? 0) + 1)
    const opening = RESOURCE_CLOSERS.get(character)
    if (opening) {
      const depth = balances.get(opening) ?? 0
      if (depth === 0) break
      balances.set(opening, depth - 1)
    }
  }
  return end
}

export function isJsonContainerText(source: string): boolean {
  if (!/^(?:\{[\s\S]*\}|\[[\s\S]*\])$/u.test(source)) return false
  try {
    JSON.parse(source)
    return true
  } catch {
    return false
  }
}

export function findQuotedPathRanges(source: string, offset: number): SourceRange[] {
  return Array.from(source.matchAll(QUOTED_PATH_PATTERN), (match) => ({
    start: offset + match.index,
    end: offset + match.index + match[0].length
  }))
}

export function findDocumentLiteralRanges(source: string, root: MarkdownSourceNode): SourceRange[] {
  const excluded: SourceRange[] = []
  const visit = (node: MarkdownSourceNode) => {
    if (
      node.type === 'code' ||
      node.type === 'inlineCode' ||
      node.type === 'html' ||
      node.type === 'math' ||
      node.type === 'inlineMath'
    ) {
      const start = node.position?.start?.offset
      const end = node.position?.end?.offset
      if (start !== undefined && end !== undefined) excluded.push({ start, end })
    } else {
      node.children?.forEach(visit)
    }
  }
  visit(root)
  return [...findShellCommandRanges(source, 0, excluded), ...findInlineJsonRanges(source, excluded)]
}

export function findShellCommandRanges(
  source: string,
  offset: number,
  excludedStarts: SourceRange[] = []
): SourceRange[] {
  const originalSource = source
  source = maskQuotePrefixes(source)
  const ranges: SourceRange[] = []
  const continuation = /(?:\r\n?|\n)[^\r\n]*/y
  let end = 0
  let excludedIndex = 0
  for (const match of source.matchAll(SHELL_COMMAND_PATTERN)) {
    if (match.index < end) continue
    while (excludedIndex < excludedStarts.length && excludedStarts[excludedIndex].end <= match.index) excludedIndex++
    const excluded = excludedStarts[excludedIndex]
    if (excluded && excluded.start <= match.index) continue
    end = match.index + match[0].length
    const heredoc = findHereDocumentEnd(originalSource, match[0], end)
    if (heredoc !== undefined) {
      end = heredoc
      ranges.push({ start: offset + match.index, end: offset + end })
      continue
    }
    let line = match[0]
    let quote = shellQuoteAtEnd(line, undefined)
    while (quote || hasShellLineContinuation(line)) {
      continuation.lastIndex = end
      if (!continuation.test(source)) break
      line = source.slice(end, continuation.lastIndex)
      quote = shellQuoteAtEnd(line, quote)
      end = continuation.lastIndex
    }
    ranges.push({ start: offset + match.index, end: offset + end })
  }
  return ranges
}

function hasShellLineContinuation(line: string): boolean {
  const marker = line.at(-1)
  if ((marker === '\\' || marker === '`') && !isEscaped(line, line.length - 1, marker)) return true
  const operator = /(?:\|\||\|&|\||&&)[\t ]*$/u.exec(line)
  return Boolean(operator && !isEscaped(line, operator.index))
}

function findHereDocumentEnd(source: string, command: string, start: number): number | undefined {
  const pattern = /(?<!<)<<(?!<)(-)?[\t ]*(?:'([^'\r\n]+)'|"([^"\r\n]+)"|([\w.-]+))/gu
  const lines = /(?:\r\n?|\n)([^\r\n]*)/y
  let previousMarkerEnd = 0
  let quote: string | undefined
  let end = start
  for (const marker of command.matchAll(pattern)) {
    quote = shellQuoteAtEnd(command.slice(previousMarkerEnd, marker.index), quote)
    previousMarkerEnd = marker.index + marker[0].length
    if (quote || isEscaped(command, marker.index)) {
      quote = shellQuoteAtEnd(marker[0], quote)
      continue
    }

    const delimiter = marker[2] ?? marker[3] ?? marker[4]
    lines.lastIndex = end
    for (let line = lines.exec(source); line; line = lines.exec(source)) {
      const unquoted = line[1].replace(QUOTE_CONTAINER_PREFIX, '')
      const content = marker[1] ? unquoted.replace(/^\t+/u, '') : unquoted
      if (content === delimiter) {
        end = lines.lastIndex
        break
      }
    }
    if (lines.lastIndex === 0) break
  }
  return end === start ? undefined : end
}

function maskQuotePrefixes(source: string): string {
  return source.replace(QUOTE_CONTAINER_PREFIX, (prefix) => ' '.repeat(prefix.length))
}

function shellQuoteAtEnd(line: string, quote: string | undefined): string | undefined {
  for (let index = 0; index < line.length; index++) {
    const character = line[index]
    if (character === '\\' && quote !== "'") index++
    else if (character === quote) quote = undefined
    else if (!quote && (character === '"' || character === "'")) quote = character
  }
  return quote
}

export function isEscaped(source: string, offset: number, escape = '\\'): boolean {
  let preceding = offset - 1
  while (source[preceding] === escape) preceding--
  return (offset - preceding) % 2 === 0
}

export function findInlineHtmlPairs(nodes: MarkdownSourceNode[]): Map<number, number> {
  const openings = new Map<string, number[]>()
  const pairs = new Map<number, number>()
  for (const [index, node] of nodes.entries()) {
    if (node.type !== 'html' || !node.value) continue
    const tag = /^<(\/?)([a-z][\w:-]*)(?=[\s/>])/iu.exec(node.value)
    if (!tag) continue

    const name = tag[2].toLowerCase()
    const stack = openings.get(name)
    if (tag[1]) {
      const start = stack?.pop()
      if (start !== undefined) pairs.set(start, index)
    } else if (!/\/\s*>$/u.test(node.value)) {
      if (stack) stack.push(index)
      else openings.set(name, [index])
    }
  }
  return pairs
}
