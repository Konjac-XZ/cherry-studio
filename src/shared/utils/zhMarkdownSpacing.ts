import { findBareFilePathMatches } from './bareFilePaths'
import {
  decodeMarkdownCharacterReference,
  detectLeadingFrontmatterRanges,
  findBareUrlRanges,
  findDocumentLiteralRanges,
  findInlineHtmlPairs,
  findQuotedPathRanges,
  findShellCommandRanges,
  isJsonContainerText,
  type MarkdownSourceNode as MarkdownNode,
  parsePostProcessingMarkdown,
  scanResourceEnd,
  type SourceRange as ProtectedRange
} from './markdownPostProcessingSource'

type OffsetEdit = {
  deleteCount: number
  offset: number
  replacement: string
}

type SpacingBoundary = 'cjk' | 'western' | 'delimited-cjk-social' | 'other' | null

type InlineSpacingUnit = {
  end: number
  firstVisible: SpacingBoundary
  lastVisible: SpacingBoundary
  raw: string
  start: number
  visibleText: string
}

type TextSpacingToken = {
  firstVisible: SpacingBoundary
  lastVisible: SpacingBoundary
  raw: string
  visibleText: string
}

const CONTAINER_TYPES = new Set(['heading', 'paragraph', 'tableCell'])
const OPAQUE_INLINE_NODE_TYPES = new Set(['break', 'image', 'imageReference', 'inlineCode', 'inlineMath'])
const EMPHASIS_TYPES = new Set(['strong', 'emphasis', 'delete'])

const EMAIL_PATTERN = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
const CHARACTER_REFERENCE_PATTERN = /&(?:#[0-9]+|#x[\da-f]+|[a-z][a-z\d]*);/giu
const ESCAPED_MARKDOWN_TEXT_PATTERN = /\\([!-/:-@[-`{-~])|&(?:#[0-9]+|#x[\da-f]+|[a-z][a-z\d]*);/giu
const RELATIVE_WINDOWS_PATH_START = String.raw`(?<![\p{L}\p{N}._])(?:\.\.?|~)\\`
const WINDOWS_PATH_PATTERN = new RegExp(
  String.raw`(?:\b[a-z]:[\\/]|\\\\|${RELATIVE_WINDOWS_PATH_START})[^\s<>"'\x60|、。，：；！？]+`,
  'giu'
)
const WINDOWS_PATH_SEGMENT = String.raw`[^\s\\/<>"'\x60|、。，：；！？]+`
const WINDOWS_PATH_WITH_SPACES_PATTERN = new RegExp(
  String.raw`(?:\b[a-z]:\\|\\\\|${RELATIVE_WINDOWS_PATH_START})(?:(?:${WINDOWS_PATH_SEGMENT})(?:[\t ]+${WINDOWS_PATH_SEGMENT})*\\)+${WINDOWS_PATH_SEGMENT}`,
  'giu'
)
const UNIX_PATH_SEGMENT = String.raw`(?:[\p{L}\p{M}\p{N}._~+@%=!()[\]-]|\\[\p{P}\t ])+`
const PATH_DELIMITER = /[\s('":：，；、（“‘【]/u
const UNIX_PATH_PATTERN = new RegExp(
  String.raw`(?<=^|${PATH_DELIMITER.source})(?:(?:\.\.?|~)?/${UNIX_PATH_SEGMENT}(?:/${UNIX_PATH_SEGMENT})*/?|${UNIX_PATH_SEGMENT}/(?:${UNIX_PATH_SEGMENT}/)*${UNIX_PATH_SEGMENT}\.[a-z][a-z0-9_-]*)`,
  'gu'
)
const SLASH_COMPOUND_PATTERN =
  /(?:\p{Script=Han}{1,2}\/\p{Script=Han}{1,2}|(?<![\p{Script=Latin}0-9._-])[\p{Script=Latin}0-9._-]+\/[\p{Script=Latin}0-9._-]+)/gu
const FILE_EXTENSION_PATTERN = /\\?\.[A-Za-z][A-Za-z0-9_-]*/gu
const HYPHENATED_IDENTIFIER_PATTERN =
  /(?<![\w.-])[A-Za-z0-9]+(?:[._][A-Za-z0-9]+)*(?:-[A-Za-z0-9]+(?:[._][A-Za-z0-9]+)*)+\b/gu
const YAML_LINE_PATTERN = /^\s*[A-Za-z0-9_-]+\s*:[\t ]+.+$/u
const CJK_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const STARTS_WITH_CJK = new RegExp(`^${CJK_PATTERN.source}`, 'u')
const WESTERN_PATTERN = /[\p{Script=Latin}0-9]/u
const SEMANTIC_CHARACTER = new RegExp(`${CJK_PATTERN.source}|${WESTERN_PATTERN.source}`, 'u')
const SEMANTIC_CHARACTERS = new RegExp(SEMANTIC_CHARACTER.source, 'gu')
const CJK_BOUNDARY = String.raw`${CJK_PATTERN.source}\p{M}*`
const SOCIAL_PREFIX = String.raw`[@#](?=[\p{L}\p{N}_])`
const ENCODED_HASH = encodedSymbol('#', 'num')
const SOCIAL_SIGIL = String.raw`(?:[@#]|${ENCODED_HASH}|${encodedSymbol('@', 'commat')})`
const CJK_SOCIAL_WORD = String.raw`[\p{L}\p{M}\p{N}_-]`
const CJK_SOCIAL_BODY = String.raw`${CJK_PATTERN.source}${CJK_SOCIAL_WORD}*(?:[.·]${CJK_SOCIAL_WORD}+)*`
const LATIN_SOCIAL_WORD = String.raw`[\p{Script=Latin}\p{M}0-9_]`
const LATIN_SOCIAL_BODY = String.raw`${LATIN_SOCIAL_WORD}+(?:[.-]${LATIN_SOCIAL_WORD}+)*`
const SOCIAL_TOKEN = String.raw`${SOCIAL_SIGIL}(?:${LATIN_SOCIAL_BODY}[._-]${CJK_SOCIAL_BODY}|${LATIN_SOCIAL_BODY}|${CJK_SOCIAL_BODY})`
const SOCIAL_START_BOUNDARY = String.raw`(?<![\p{Script=Latin}0-9_@#&\\])`
const SOCIAL_ATOM = new RegExp(`${SOCIAL_START_BOUNDARY}${SOCIAL_TOKEN}`, 'gu')
const SOCIAL_TOKEN_SOURCE = new RegExp(`^${SOCIAL_TOKEN}$`, 'u')
const ENDS_WITH_LATIN_SOCIAL = new RegExp(`${SOCIAL_START_BOUNDARY}${SOCIAL_SIGIL}${LATIN_SOCIAL_BODY}$`, 'u')
const NUMBER = String.raw`(?:[0-9]+(?:[.,][0-9]+)*|\.[0-9]+)`
const NUMBER_START = String.raw`(?:[0-9]|\.[0-9])`
const STARTS_WITH_NUMBER = new RegExp(`^${NUMBER_START}`, 'u')
const ENCODED_PERCENT = `(?:${encodedSymbol('%', 'percnt')}|${encodedSymbol('％')})`
const EXPRESSION_OPERATOR = String.raw`[\t ]*[-+−=＝<>＜＞≤≥≠≈≡*/×÷^]`
const EXPONENT = String.raw`(?:[eE][-+]?[0-9]+)?`
const PERCENT_EXPRESSION_END = String.raw`(?:[\t ]*${NUMBER}|${EXPRESSION_OPERATOR})`
const PERCENT_EXPRESSION = String.raw`[\t ]*(?:[%％]|${ENCODED_PERCENT})${PERCENT_EXPRESSION_END}`
const EXPRESSION_TAIL = String.raw`${EXPONENT}(?:${EXPRESSION_OPERATOR}|${PERCENT_EXPRESSION})`
const SIGN = String.raw`[-+−±]`
const ENCODED_PLUS = encodedSymbol('+', 'plus')
const ENCODED_SIGN = `(?:${ENCODED_PLUS}|${encodedSymbol('-')}|${encodedSymbol('−', 'minus')}|${encodedSymbol('±', 'plusmn', 'PlusMinus', 'pm')})`
const SOURCE_SIGN = `(?:${SIGN}|${ENCODED_SIGN})`
const ENCODED_SIGNED_EXPRESSION = String.raw`(?:${ENCODED_SIGN}${NUMBER}${EXPRESSION_TAIL}|${SIGN}${NUMBER}${EXPONENT}[\t ]*${ENCODED_PERCENT}${PERCENT_EXPRESSION_END})`
const ENCODED_SIGNED_EXPRESSION_ATOM = new RegExp(ENCODED_SIGNED_EXPRESSION, 'gu')
const ENCODED_SIGNED_EXPRESSION_SOURCE = new RegExp(`^${ENCODED_SIGNED_EXPRESSION}$`, 'u')
const CURRENCY = String.raw`\p{Sc}`
const ENCODED_CURRENCY = `(?:${encodedSymbol('$', 'dollar')}|${encodedSymbol('＄')}|${encodedSymbol('¥', 'yen')}|${encodedSymbol('￥')}|${encodedSymbol('€', 'euro')}|${encodedSymbol('£', 'pound')}|${encodedSymbol('₩')})`
const QUANTITY_SEPARATOR = String.raw`[\t \u00a0\u202f]`
const NUMBER_PREFIX = String.raw`(?:${SIGN}(?!${NUMBER}${EXPRESSION_TAIL})${CURRENCY}?(?=${NUMBER_START})|${CURRENCY}${SIGN}?(?=${QUANTITY_SEPARATOR}?${NUMBER_START}))`
const QUANTITY_SUFFIX = String.raw`[%％‰°℃℉\p{Sc}]`
const NUMBER_SUFFIX = String.raw`[0-9]${QUANTITY_SEPARATOR}?${QUANTITY_SUFFIX}`
const ENCODED_LANGUAGE = String.raw`(?:[CcFf]${ENCODED_HASH}|[CcGg](?:${ENCODED_PLUS}(?:\+|${ENCODED_PLUS})|\+${ENCODED_PLUS}))`
const LANGUAGE_NAME = String.raw`(?:[CcGg]\+\+|[CcFf]#|${ENCODED_LANGUAGE})`
const ENCODED_LANGUAGE_ATOM = new RegExp(String.raw`(?<![\p{Script=Latin}0-9_])${ENCODED_LANGUAGE}`, 'gu')
const ENCODED_LANGUAGE_SOURCE = new RegExp(`^${ENCODED_LANGUAGE}$`, 'u')
const LANGUAGE_SUFFIX = String.raw`(?<![\p{Script=Latin}0-9_])${LANGUAGE_NAME}`
const WESTERN_START = String.raw`(?:${WESTERN_PATTERN.source}|\.(?=[0-9])|${SOCIAL_PREFIX}|${NUMBER_PREFIX}|©(?=\p{Script=Latin}|[0-9]))`
const WESTERN_END = String.raw`(?:${WESTERN_PATTERN.source}\p{M}*|${NUMBER_SUFFIX}|${LANGUAGE_SUFFIX}|[0-9\p{Script=Latin}][®™])`
const STARTS_WITH_WESTERN = new RegExp(`^${WESTERN_START}`, 'u')
const ENDS_WITH_WESTERN = new RegExp(`${WESTERN_END}$`, 'u')
const ENCODED_QUANTITY_SUFFIX = `(?:${ENCODED_PERCENT}|${encodedSymbol('‰', 'permil')}|${encodedSymbol('°', 'deg')}|${encodedSymbol('℃')}|${encodedSymbol('℉')}|${ENCODED_CURRENCY})`
const ENCODED_QUANTITY_SEPARATOR = `(?:${encodedSymbol('\u00a0', 'nbsp', 'NonBreakingSpace')}|${encodedSymbol('\u202f')})`
const SOURCE_QUANTITY_SEPARATOR = `(?:${QUANTITY_SEPARATOR}|${ENCODED_QUANTITY_SEPARATOR})`
const TRAILING_CURRENCY_AFTER_CJK = new RegExp(
  `(?<=${CJK_BOUNDARY})(?:${CURRENCY}|${ENCODED_CURRENCY})${SOURCE_QUANTITY_SEPARATOR}?$`,
  'u'
)
const MARKER = String.raw`(?:\*{1,3}|_{1,3}|~{1,2})`
const LITERAL_QUANTITY_SUFFIX = String.raw`(?:${QUANTITY_SUFFIX}|${ENCODED_QUANTITY_SUFFIX})`
const FORMATTED_QUANTITY_SUFFIX = String.raw`(?<quantityMarker>${MARKER})${LITERAL_QUANTITY_SUFFIX}\k<quantityMarker>`
const FORMATTED_NUMBER = String.raw`(?<numberMarker>${MARKER})${SOURCE_SIGN}?${NUMBER}\k<numberMarker>`
const ENCODED_NUMBER_PREFIX = String.raw`(?:${SOURCE_SIGN}?${ENCODED_CURRENCY}|${ENCODED_CURRENCY}${SOURCE_SIGN}?|${ENCODED_SIGN}${CURRENCY}?|${CURRENCY}${ENCODED_SIGN})`
const SOURCE_QUANTITY_END = String.raw`(?:${QUANTITY_SEPARATOR}?(?:${ENCODED_QUANTITY_SUFFIX}|${FORMATTED_QUANTITY_SUFFIX})|${ENCODED_QUANTITY_SEPARATOR}${LITERAL_QUANTITY_SUFFIX})`
const SOURCE_QUANTITY = String.raw`(?:${SIGN}?${NUMBER}${SOURCE_QUANTITY_END}(?![0-9])|${FORMATTED_NUMBER}${LITERAL_QUANTITY_SUFFIX}(?![0-9])|(?:${ENCODED_NUMBER_PREFIX}${SOURCE_QUANTITY_SEPARATOR}?|${CURRENCY}${SIGN}?${ENCODED_QUANTITY_SEPARATOR})${NUMBER}${LITERAL_QUANTITY_SUFFIX}?)`
const SOURCE_QUANTITY_ATOM = new RegExp(String.raw`(?<![0-9]|[0-9][.,])${SOURCE_QUANTITY}`, 'gu')
const SOURCE_QUANTITY_SOURCE = new RegExp(`^${SOURCE_QUANTITY}$`, 'u')
const FORMATTED_SYMBOL = String.raw`(?:${SOCIAL_TOKEN}|${NUMBER}${QUANTITY_SEPARATOR}?${QUANTITY_SUFFIX}|${SIGN}${NUMBER}${QUANTITY_SUFFIX}?|${NUMBER_PREFIX}${QUANTITY_SEPARATOR}?${NUMBER}${QUANTITY_SUFFIX}?|${SOURCE_QUANTITY}|${LANGUAGE_NAME})`
const FORMATTED_SYMBOL_LITERAL = String.raw`(?<marker>${MARKER})(?<body>${FORMATTED_SYMBOL})\k<marker>`
const FORMATTED_SYMBOL_ATOM = new RegExp(String.raw`(?<![\\*_~])${FORMATTED_SYMBOL_LITERAL}(?![*_~])`, 'gu')
const FORMATTED_SYMBOL_SOURCE = new RegExp(`^${FORMATTED_SYMBOL_LITERAL}$`, 'u')
const STARTS_WITH_FORMATTED_SYMBOL = new RegExp(`^${FORMATTED_SYMBOL_LITERAL}(?![*_~])`, 'u')
const ENDS_WITH_FORMATTED_SYMBOL = new RegExp(String.raw`(?<![\\*_~])${FORMATTED_SYMBOL_LITERAL}$`, 'u')
const LEADING_QUANTITY_SUFFIX = new RegExp(
  `^(?:${QUANTITY_SEPARATOR}|${ENCODED_QUANTITY_SEPARATOR})?${LITERAL_QUANTITY_SUFFIX}`,
  'u'
)
const LEADING_VISIBLE_QUANTITY_SUFFIX = new RegExp(`^${QUANTITY_SEPARATOR}?${QUANTITY_SUFFIX}`, 'u')
const QUANTITY_SUFFIX_ONLY = new RegExp(`^${QUANTITY_SUFFIX}$`, 'u')
const SPACING_BOUNDARY = new RegExp(
  `(?=(?:\\*\\*)?${WESTERN_START})(?<=${CJK_BOUNDARY})|(?=${CJK_PATTERN.source})(?<=${WESTERN_END})`,
  'gu'
)

function encodedSymbol(symbol: string, ...names: string[]): string {
  const code = symbol.charCodeAt(0)
  const decimal = code.toString(10)
  const hex = code.toString(16)
  const hexPattern = hex.replace(/[a-f]/g, (digit) => `[${digit}${digit.toUpperCase()}]`)
  const references = [`#0{0,${7 - decimal.length}}${decimal}`, `#[xX]0{0,${6 - hex.length}}${hexPattern}`, ...names]
  const reference = `&(?:${references.join('|')});`
  return code < 128 ? String.raw`(?:\\\x${hex}|${reference})` : reference
}

export function normalizeZhMarkdownTextSpacing(markdown: string): string {
  if (!markdown || (!CJK_PATTERN.test(markdown) && !markdown.includes('&#'))) {
    return markdown
  }

  if (looksLikeStructuredText(markdown)) {
    return markdown
  }

  const protectedRanges = detectLeadingFrontmatterRanges(markdown)

  try {
    const root = parsePostProcessingMarkdown(markdown)
    const edits: OffsetEdit[] = []
    collectContainerSpacingEdits(
      root,
      markdown,
      protectedRanges,
      findDocumentLiteralRanges(markdown, root),
      hasFragmentLinks(root),
      edits
    )
    if (edits.length === 0) return markdown

    const spaced = applyOffsetEdits(markdown, edits)
    const spacedTree = parsePostProcessingMarkdown(spaced)
    if (hasSameSpacingStructure(root, spacedTree, markdown, spaced)) return spaced

    const safeEdits = keepEditsInUnchangedBlocks(root.children, spacedTree.children, edits, markdown, spaced)
    if (safeEdits.length === 0 || safeEdits.length === edits.length) return markdown
    const safeSpacing = applyOffsetEdits(markdown, safeEdits)
    return hasSameSpacingStructure(root, parsePostProcessingMarkdown(safeSpacing), markdown, safeSpacing)
      ? safeSpacing
      : markdown
  } catch {
    return markdown
  }
}

function keepEditsInUnchangedBlocks(
  originalBlocks: MarkdownNode[],
  spacedBlocks: MarkdownNode[],
  edits: OffsetEdit[],
  originalSource: string,
  spacedSource: string
): OffsetEdit[] {
  const spacedByStart = new Map(spacedBlocks.map((block) => [block.position?.start?.offset, block]))
  const accepted: OffsetEdit[] = []
  let editIndex = 0
  let shift = 0

  for (const block of originalBlocks) {
    const range = getNodeRange(block)
    if (!range) continue
    const spacedBlock = spacedByStart.get(range.start + shift)
    const firstEdit = editIndex
    while (editIndex < edits.length && edits[editIndex].offset < range.end) {
      const edit = edits[editIndex++]
      shift += edit.replacement.length - edit.deleteCount
    }
    if (
      editIndex > firstEdit &&
      spacedBlock?.position?.end?.offset === range.end + shift &&
      hasSameSpacingStructure(block, spacedBlock, originalSource, spacedSource)
    ) {
      for (let index = firstEdit; index < editIndex; index++) accepted.push(edits[index])
    }
  }
  return accepted
}

function hasSameSpacingStructure(
  original: MarkdownNode,
  spaced: MarkdownNode,
  originalSource: string,
  spacedSource: string
): boolean {
  return (
    markdownStructure(original) === markdownStructure(spaced) ||
    markdownStructure(original, originalSource) === markdownStructure(spaced, spacedSource)
  )
}

function hasFragmentLinks(node: MarkdownNode): boolean {
  return Boolean(
    node.url?.startsWith('#') ||
    (node.type === 'html' && /\bhref\s*=\s*['"]?#/iu.test(node.value ?? '')) ||
    node.children?.some(hasFragmentLinks)
  )
}

function markdownStructure(node: MarkdownNode, source?: string): string {
  return JSON.stringify(node, function (key, value) {
    if (key === 'position' || key === 'data') return undefined
    if (key === 'children') {
      const children: MarkdownNode[] = []
      for (const originalChild of value as MarkdownNode[]) {
        const child = preserveFormattedSymbolSpelling(originalChild, source)
        if (child.type !== 'text') {
          children.push(child)
          continue
        }
        if (!child.value?.replaceAll(' ', '')) continue
        const previous = children.at(-1)
        if (previous?.type === 'text') {
          children[children.length - 1] = { type: 'text', value: previous.value + child.value }
        } else {
          children.push(child)
        }
      }
      return children
    }
    return key === 'value' && this.type === 'text' ? (value as string).replaceAll(' ', '') : value
  })
}

function preserveFormattedSymbolSpelling(node: MarkdownNode, source?: string): MarkdownNode {
  if (source !== undefined && node.type && EMPHASIS_TYPES.has(node.type)) {
    const range = getNodeRange(node)
    const raw = range && source.slice(range.start, range.end)
    if (raw && FORMATTED_SYMBOL_SOURCE.test(raw)) {
      // An isolated symbol token can begin rendering as formatting when its outer spacings are added.
      const value = raw.replaceAll(
        ESCAPED_MARKDOWN_TEXT_PATTERN,
        (match: string, escaped?: string) => escaped ?? decodeMarkdownCharacterReference(match)
      )
      return { type: 'text', value }
    }
  }
  return node
}

function collectContainerSpacingEdits(
  node: MarkdownNode,
  markdown: string,
  protectedRanges: ProtectedRange[],
  documentLiteralRanges: ProtectedRange[],
  preserveHeadingAnchors: boolean,
  edits: OffsetEdit[]
): void {
  if (node.type === 'heading' && preserveHeadingAnchors) return

  if (node.type && CONTAINER_TYPES.has(node.type)) {
    const nodeRange = getNodeRange(node)
    if (!nodeRange || isProtectedOffsetRange(nodeRange.start, nodeRange.end, protectedRanges)) {
      return
    }

    const visibleText = collectContainerVisibleText(node)
    if (visibleText && looksLikeStructuredText(visibleText)) {
      return
    }

    const source = markdown.slice(nodeRange.start, nodeRange.end)
    const inlineProtectedRanges = [
      ...findQuotedPathRanges(source, nodeRange.start),
      ...findShellCommandRanges(source, nodeRange.start),
      ...documentLiteralRanges.filter(({ start, end }) => start < nodeRange.end && end > nodeRange.start)
    ]
    const spacedContainer = buildSpacedCompositeUnit(node, markdown, inlineProtectedRanges)
    if (spacedContainer && spacedContainer.raw !== source) {
      edits.push({
        deleteCount: nodeRange.end - nodeRange.start,
        offset: nodeRange.start,
        replacement: spacedContainer.raw
      })
    }
    return
  }

  for (const child of node.children || []) {
    collectContainerSpacingEdits(child, markdown, protectedRanges, documentLiteralRanges, preserveHeadingAnchors, edits)
  }
}

function buildSpacedCompositeUnit(
  node: MarkdownNode,
  markdown: string,
  protectedRanges: ProtectedRange[]
): InlineSpacingUnit | null {
  const nodeRange = getNodeRange(node)
  if (!nodeRange) {
    return null
  }

  const childUnits = buildInlineSpacingUnits(node.children || [], markdown, protectedRanges)
  if (childUnits.length === 0) {
    const raw = markdown.slice(nodeRange.start, nodeRange.end)
    return {
      end: nodeRange.end,
      firstVisible: findFirstTextBoundary(raw),
      lastVisible: findLastTextBoundary(raw),
      raw,
      start: nodeRange.start,
      visibleText: raw
    }
  }

  let raw = ''
  let cursor = nodeRange.start
  let lastVisible: SpacingBoundary = null
  let previousVisibleUnit: InlineSpacingUnit | null = null

  for (const unit of childUnits) {
    let childUnit = unit
    const gap = markdown.slice(cursor, childUnit.start)
    if (cursor <= childUnit.start) {
      raw += isProtectedOffsetRange(cursor - 1, childUnit.start + 1, protectedRanges)
        ? gap
        : normalizeInlineSlotGap(gap, previousVisibleUnit, childUnit)
    }

    if (
      childUnit.start === cursor &&
      previousVisibleUnit?.end === cursor &&
      STARTS_WITH_NUMBER.test(childUnit.visibleText)
    ) {
      const currency = TRAILING_CURRENCY_AFTER_CJK.exec(previousVisibleUnit.raw)?.[0]
      if (currency && !isProtectedOffsetRange(cursor - currency.length - 1, cursor + 1, protectedRanges)) {
        raw = `${raw.slice(0, -currency.length)} ${currency}`
      }
    }

    if (childUnit.start === cursor && previousVisibleUnit && /[0-9]$/u.test(previousVisibleUnit.visibleText)) {
      const suffix = LEADING_QUANTITY_SUFFIX.exec(childUnit.raw)?.[0]
      if (suffix && !isProtectedOffsetRange(cursor - 1, cursor + suffix.length + 1, protectedRanges)) {
        const rest = childUnit.raw.slice(suffix.length)
        const visibleSuffix = LEADING_VISIBLE_QUANTITY_SUFFIX.exec(childUnit.visibleText)?.[0]
        const restVisible = visibleSuffix ? childUnit.visibleText.slice(visibleSuffix.length) : ''
        if (STARTS_WITH_CJK.test(rest) || (rest.startsWith('&') && STARTS_WITH_CJK.test(restVisible))) {
          childUnit = { ...childUnit, raw: `${suffix} ${rest}` }
        } else if (!rest) {
          childUnit = { ...childUnit, lastVisible: 'western' }
        }
      } else if (
        QUANTITY_SUFFIX_ONLY.test(childUnit.visibleText) &&
        !isProtectedOffsetRange(cursor - 1, childUnit.end, protectedRanges)
      ) {
        childUnit = { ...childUnit, lastVisible: 'western' }
      }
    }
    raw += childUnit.raw
    cursor = childUnit.end
    lastVisible = childUnit.lastVisible ?? lastVisible

    if (childUnit.firstVisible) previousVisibleUnit = childUnit
    else if (endsWithWhitespace(childUnit.raw) || /^<br\b[^>]*>$/iu.test(childUnit.raw)) previousVisibleUnit = null
  }

  if (cursor < nodeRange.end) {
    raw += markdown.slice(cursor, nodeRange.end)
  }

  const visibleText = childUnits.map((childUnit) => childUnit.visibleText).join('')
  const hasDelimitedLabel =
    node.type && (EMPHASIS_TYPES.has(node.type) || node.type === 'link' || node.type === 'linkReference')
  if (hasDelimitedLabel && isCjkSocialToken(visibleText)) {
    lastVisible = 'delimited-cjk-social'
  }

  return {
    end: nodeRange.end,
    firstVisible: findFirstVisibleChild(childUnits),
    lastVisible,
    raw,
    start: nodeRange.start,
    visibleText
  }
}

function buildInlineSpacingUnits(
  nodes: MarkdownNode[],
  markdown: string,
  protectedRanges: ProtectedRange[]
): InlineSpacingUnit[] {
  const units: InlineSpacingUnit[] = []

  const htmlPairs = findInlineHtmlPairs(nodes)
  for (let index = 0; index < nodes.length; index += 1) {
    const htmlEnd = htmlPairs.get(index)
    const htmlAtom = htmlEnd === undefined ? null : buildOpaqueInlineAtomMatch(nodes, index, htmlEnd, markdown)
    if (htmlAtom) {
      units.push(htmlAtom.unit)
      index = htmlAtom.endIndex
      continue
    }

    const unit = buildInlineSpacingUnit(nodes[index], markdown, protectedRanges)
    if (unit) {
      units.push(unit)
    }
  }

  return units
}

function buildInlineSpacingUnit(
  node: MarkdownNode,
  markdown: string,
  protectedRanges: ProtectedRange[]
): InlineSpacingUnit | null {
  if (!node.type) {
    return null
  }

  if (node.type === 'text') {
    return buildTextSpacingUnit(node, markdown, protectedRanges)
  }

  if (
    (node.type === 'link' && isAutolinkLikeLink(node)) ||
    (node.type === 'linkReference' && node.referenceType !== 'full')
  ) {
    return buildOpaqueInlineUnit(node, markdown, collectNodeVisibleText(node))
  }

  if (OPAQUE_INLINE_NODE_TYPES.has(node.type) || node.type === 'html') {
    return buildOpaqueInlineUnit(node, markdown, collectNodeVisibleText(node))
  }

  if (node.children?.length) {
    return buildSpacedCompositeUnit(node, markdown, protectedRanges)
  }

  return buildOpaqueInlineUnit(node, markdown, collectNodeVisibleText(node))
}

function buildTextSpacingUnit(
  node: MarkdownNode,
  markdown: string,
  protectedRanges: ProtectedRange[]
): InlineSpacingUnit | null {
  const nodeRange = getNodeRange(node)
  if (!nodeRange) {
    return null
  }

  const raw = markdown.slice(nodeRange.start, nodeRange.end)
  const localRanges = protectedRanges
    .filter(({ start, end }) => start < nodeRange.end && end > nodeRange.start)
    .map(({ start, end }) => ({
      start: Math.max(0, start - nodeRange.start),
      end: Math.min(raw.length, end - nodeRange.start)
    }))
  const spaced = normalizeTextSpacingWithAtoms(raw, localRanges, markdown[nodeRange.start - 1])

  const visible = node.value && /[&\\]/u.test(raw) ? node.value : spaced
  return {
    end: nodeRange.end,
    firstVisible: findFirstTextBoundary(visible),
    lastVisible: findLastTextBoundary(visible),
    raw: spaced,
    start: nodeRange.start,
    visibleText: visible
  }
}

function buildOpaqueInlineUnit(node: MarkdownNode, markdown: string, visibleText: string): InlineSpacingUnit | null {
  const nodeRange = getNodeRange(node)
  if (!nodeRange) {
    return null
  }

  const raw = markdown.slice(nodeRange.start, nodeRange.end)
  return {
    end: nodeRange.end,
    firstVisible: findFirstAtomBoundaryChar(visibleText),
    lastVisible: findLastAtomBoundaryChar(visibleText),
    raw,
    start: nodeRange.start,
    visibleText
  }
}

function buildOpaqueInlineAtomMatch(
  nodes: MarkdownNode[],
  startIndex: number,
  endIndex: number,
  markdown: string
): { endIndex: number; unit: InlineSpacingUnit } | null {
  const startRange = getNodeRange(nodes[startIndex])
  const endRange = getNodeRange(nodes[endIndex])
  if (!startRange || !endRange) {
    return null
  }

  const visibleText = nodes
    .slice(startIndex, endIndex + 1)
    .map((node) => collectNodeVisibleText(node))
    .join('')
  return {
    endIndex,
    unit: {
      end: endRange.end,
      firstVisible: findFirstAtomBoundaryChar(visibleText),
      lastVisible: findLastAtomBoundaryChar(visibleText),
      raw: markdown.slice(startRange.start, endRange.end),
      start: startRange.start,
      visibleText
    }
  }
}

function normalizeInlineSlotGap(gap: string, leftUnit: InlineSpacingUnit | null, rightUnit: InlineSpacingUnit): string {
  const leftVisible = leftUnit?.lastVisible ?? null
  const rightVisible = rightUnit.firstVisible
  if (!leftVisible || !rightVisible) {
    return gap
  }

  if (gap) return gap
  if (leftUnit && /^\$[0-9][^$]*\$$/u.test(leftUnit.raw) && /^[0-9]/u.test(rightUnit.raw)) return gap

  if (
    leftUnit &&
    (endsWithWhitespace(leftUnit.raw) ||
      endsWithWhitespace(leftUnit.visibleText) ||
      startsWithWhitespace(rightUnit.raw) ||
      startsWithWhitespace(rightUnit.visibleText))
  ) {
    return gap
  }

  return shouldInsertSpaceBetween(leftVisible, rightVisible) ? ' ' : gap
}

function shouldInsertSpaceBetween(leftVisible: SpacingBoundary, rightVisible: SpacingBoundary): boolean {
  return (
    (leftVisible === 'cjk' && rightVisible === 'western') ||
    (leftVisible === 'western' && rightVisible === 'cjk') ||
    (leftVisible === 'delimited-cjk-social' && (rightVisible === 'cjk' || rightVisible === 'western'))
  )
}

function collectContainerVisibleText(node: MarkdownNode): string {
  return (node.children || []).map((child) => collectNodeVisibleText(child)).join('')
}

function collectNodeVisibleText(node: MarkdownNode): string {
  if (node.type === 'html' || node.type === 'break') {
    return ''
  }

  if (typeof node.value === 'string') {
    return node.value
  }

  return (node.children || []).map((child) => collectNodeVisibleText(child)).join('')
}

function normalizeRanges(ranges: ProtectedRange[]): ProtectedRange[] {
  if (ranges.length <= 1) {
    return ranges
  }

  const sortedRanges = [...ranges].sort((left, right) => left.start - right.start)
  const mergedRanges: ProtectedRange[] = []

  for (const range of sortedRanges) {
    const lastRange = mergedRanges[mergedRanges.length - 1]
    if (!lastRange || range.start >= lastRange.end) {
      mergedRanges.push({ ...range })
      continue
    }

    lastRange.end = Math.max(lastRange.end, range.end)
  }

  return mergedRanges
}

function normalizeTextSpacingWithAtoms(text: string, protectedRanges: ProtectedRange[], preceding?: string): string {
  const posixPaths = text.includes('/')
    ? findBareFilePathMatches(text, 'posix').filter(
        (match) => match.start > 0 || !preceding || PATH_DELIMITER.test(preceding)
      )
    : []
  const atomRanges = normalizeRanges([
    ...protectedRanges,
    ...findBareUrlRanges(text),
    ...findEscapedPathRanges(text, preceding),
    ...posixPaths,
    ...(/[\\/]/u.test(text) ? findBareFilePathMatches(text, 'windows') : []),
    ...collectTextAtomRanges(text, preceding)
  ])
  if (atomRanges.length === 0) {
    return text.replace(SPACING_BOUNDARY, ' ')
  }

  const tokens: TextSpacingToken[] = []
  let cursor = 0

  for (const range of atomRanges) {
    if (cursor < range.start) {
      tokens.push(buildMutableTextToken(text.slice(cursor, range.start)))
    }

    const raw = text.slice(range.start, range.end)
    tokens.push(
      isProtectedOffsetRange(range.start, range.end, protectedRanges)
        ? { raw, firstVisible: null, lastVisible: null, visibleText: raw }
        : buildAtomTextToken(raw)
    )
    cursor = range.end
  }

  if (cursor < text.length) {
    tokens.push(buildMutableTextToken(text.slice(cursor)))
  }

  return composeTextSpacingTokens(tokens)
}

function findEscapedPathRanges(text: string, preceding?: string): ProtectedRange[] {
  if (!/[&\\]/u.test(text)) return []

  const chunks: string[] = []
  const sourceOffsets = [0]
  let cursor = 0
  for (const match of text.matchAll(ESCAPED_MARKDOWN_TEXT_PATTERN)) {
    chunks.push(text.slice(cursor, match.index))
    for (; cursor < match.index; cursor++) sourceOffsets.push(cursor + 1)

    const decoded = match[1] ?? decodeMarkdownCharacterReference(match[0])
    chunks.push(decoded)
    for (let index = 1; index < decoded.length; index++) sourceOffsets.push(cursor)
    cursor += match[0].length
    sourceOffsets.push(cursor)
  }
  if (chunks.length === 0) return []
  chunks.push(text.slice(cursor))
  for (; cursor < text.length; cursor++) sourceOffsets.push(cursor + 1)

  const rendered = chunks.join('')
  if (rendered === text || !/[\\/]/u.test(rendered)) return []
  return [...findBareFilePathMatches(rendered, 'posix'), ...findBareFilePathMatches(rendered, 'windows')]
    .filter((match) => match.start > 0 || !preceding || PATH_DELIMITER.test(preceding))
    .map(({ start, end }) => ({ start: sourceOffsets[start], end: sourceOffsets[end] }))
}

function collectTextAtomRanges(text: string, preceding?: string): ProtectedRange[] {
  return [
    EMAIL_PATTERN,
    WINDOWS_PATH_PATTERN,
    WINDOWS_PATH_WITH_SPACES_PATTERN,
    UNIX_PATH_PATTERN,
    SLASH_COMPOUND_PATTERN,
    FILE_EXTENSION_PATTERN,
    HYPHENATED_IDENTIFIER_PATTERN,
    SOCIAL_ATOM,
    ENCODED_SIGNED_EXPRESSION_ATOM,
    SOURCE_QUANTITY_ATOM,
    ENCODED_LANGUAGE_ATOM,
    FORMATTED_SYMBOL_ATOM,
    CHARACTER_REFERENCE_PATTERN
  ].flatMap((pattern) => {
    const ranges: ProtectedRange[] = []
    pattern.lastIndex = 0

    let match: RegExpExecArray | null
    while ((match = pattern.exec(text)) !== null) {
      if (pattern === UNIX_PATH_PATTERN && match.index === 0 && preceding && !PATH_DELIMITER.test(preceding)) continue
      let end = match.index + match[0].length
      if (pattern === UNIX_PATH_PATTERN) end = scanResourceEnd(text, match.index, end, true)
      if (pattern === WINDOWS_PATH_WITH_SPACES_PATTERN && text[end] === '/') {
        const connector = /\.[a-z\d_-]+(和|或)$/iu.exec(match[0])?.[1]
        if (connector) end -= connector.length
      }
      ranges.push({ end, start: match.index })
    }

    return ranges
  })
}

function buildMutableTextToken(raw: string): TextSpacingToken {
  const spaced = raw.replace(SPACING_BOUNDARY, ' ')
  return {
    firstVisible: findFirstTextBoundary(spaced),
    lastVisible: findLastTextBoundary(spaced),
    raw: spaced,
    visibleText: spaced
  }
}

function buildAtomTextToken(raw: string): TextSpacingToken {
  if (ENCODED_SIGNED_EXPRESSION_SOURCE.test(raw)) {
    return { raw, firstVisible: 'other', lastVisible: findLastTextBoundary(raw), visibleText: raw }
  }

  const formattedBody = FORMATTED_SYMBOL_SOURCE.exec(raw)?.groups?.body
  if (SOURCE_QUANTITY_SOURCE.test(raw) || ENCODED_LANGUAGE_SOURCE.test(raw) || formattedBody) {
    return {
      raw,
      firstVisible: 'western',
      lastVisible: formattedBody && isCjkSocialToken(formattedBody) ? 'delimited-cjk-social' : 'western',
      visibleText: raw
    }
  }

  if (SOCIAL_TOKEN_SOURCE.test(raw)) {
    return { raw, firstVisible: 'western', lastVisible: findLastTextBoundary(raw), visibleText: raw }
  }

  if (raw.startsWith('&') && raw.endsWith(';')) {
    const visibleText = decodeMarkdownCharacterReference(raw)
    if (visibleText !== raw) {
      return {
        firstVisible: findFirstTextBoundary(visibleText),
        lastVisible: findLastTextBoundary(visibleText),
        raw,
        visibleText
      }
    }
  }
  return buildTextSpacingToken(raw, raw)
}

function isCjkSocialToken(text: string): boolean {
  return CJK_PATTERN.test(text) && SOCIAL_TOKEN_SOURCE.test(text)
}

function buildTextSpacingToken(raw: string, visibleText: string): TextSpacingToken {
  return {
    firstVisible: findFirstAtomBoundaryChar(visibleText),
    lastVisible: findLastAtomBoundaryChar(visibleText),
    raw,
    visibleText
  }
}

function composeTextSpacingTokens(tokens: TextSpacingToken[]): string {
  let result = ''
  let previousVisibleToken: TextSpacingToken | null = null

  for (const token of tokens) {
    result += normalizeTextTokenBoundary(previousVisibleToken, token)
    result += token.raw

    if (token.firstVisible) {
      previousVisibleToken = token
    } else if (token.visibleText && !token.visibleText.trim()) {
      previousVisibleToken = null
    } else if (previousVisibleToken) {
      const previousToken = previousVisibleToken
      previousVisibleToken = {
        firstVisible: previousToken.firstVisible,
        lastVisible: previousToken.lastVisible,
        raw: `${previousToken.raw}${token.raw}`,
        visibleText: previousToken.visibleText
      }
    }
  }

  return result
}

function normalizeTextTokenBoundary(leftToken: TextSpacingToken | null, rightToken: TextSpacingToken): string {
  const leftVisible = leftToken?.lastVisible ?? null
  const rightVisible = rightToken.firstVisible
  if (!leftVisible || !rightVisible) {
    return ''
  }

  if (leftToken && (endsWithWhitespace(leftToken.raw) || startsWithWhitespace(rightToken.raw))) {
    return ''
  }

  if (/^www\./iu.test(rightToken.raw)) return ''

  return shouldInsertSpaceBetween(leftVisible, rightVisible) ? ' ' : ''
}

function looksLikeStructuredText(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) {
    return false
  }

  if (isJsonContainerText(trimmed)) {
    return true
  }

  const lines = trimmed
    .split(/\r\n?|\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length > 0 && lines.every((line) => YAML_LINE_PATTERN.test(line))) {
    return true
  }

  return !CJK_PATTERN.test(text) && findBareUrlRanges(text).length > 0
}

function applyOffsetEdits(source: string, edits: OffsetEdit[]): string {
  const chunks: string[] = []
  let cursor = 0
  for (const { offset, deleteCount, replacement } of edits.sort((left, right) => left.offset - right.offset)) {
    if (offset < cursor) return source
    chunks.push(source.slice(cursor, offset), replacement)
    cursor = offset + deleteCount
  }
  chunks.push(source.slice(cursor))
  return chunks.join('')
}

function isAutolinkLikeLink(node: MarkdownNode): boolean {
  if (!node.url || !node.children || node.children.length !== 1 || node.children[0].type !== 'text') {
    return false
  }

  const label = node.children[0].value?.trim()
  if (!label) {
    return false
  }

  return normalizeUrlLikeValue(label) === normalizeUrlLikeValue(node.url)
}

function getNodeRange(node: MarkdownNode): ProtectedRange | null {
  const start = node.position?.start?.offset
  const end = node.position?.end?.offset
  if (typeof start !== 'number' || typeof end !== 'number' || end <= start) {
    return null
  }

  return { end, start }
}

function normalizeUrlLikeValue(value: string): string {
  return value
    .replace(/^mailto:/iu, '')
    .replace(/^https?:\/\//iu, '')
    .replace(/\/$/u, '')
    .toLowerCase()
}

function isProtectedOffsetRange(start: number, end: number, protectedRanges: ProtectedRange[]): boolean {
  return protectedRanges.some((range) => start < range.end && end > range.start)
}

function classifyVisibleChar(char: string | undefined): SpacingBoundary {
  if (!char) return null
  if (CJK_PATTERN.test(char)) return 'cjk'
  return WESTERN_PATTERN.test(char) ? 'western' : 'other'
}

function findFirstTextBoundary(text: string): SpacingBoundary {
  const trimmed = text.trimStart()
  if (STARTS_WITH_WESTERN.test(trimmed) || STARTS_WITH_FORMATTED_SYMBOL.test(trimmed)) return 'western'
  return classifyVisibleChar(text.match(/\S/u)?.[0])
}

function findLastTextBoundary(text: string): SpacingBoundary {
  const trimmed = text.trimEnd()
  if (
    ENDS_WITH_WESTERN.test(trimmed) ||
    ENDS_WITH_FORMATTED_SYMBOL.test(trimmed) ||
    ENDS_WITH_LATIN_SOCIAL.test(trimmed)
  ) {
    return 'western'
  }
  return classifyVisibleChar(text.match(/([^\s\p{M}])\p{M}*\s*$/u)?.[1])
}

function findFirstAtomBoundaryChar(text: string): SpacingBoundary {
  const boundary = findFirstTextBoundary(text)
  return boundary === 'western' ? boundary : (classifyVisibleChar(text.match(SEMANTIC_CHARACTER)?.[0]) ?? boundary)
}

function findLastAtomBoundaryChar(text: string): SpacingBoundary {
  return classifyVisibleChar(text.match(SEMANTIC_CHARACTERS)?.at(-1)) ?? findLastTextBoundary(text)
}

function findFirstVisibleChild(units: InlineSpacingUnit[]): SpacingBoundary {
  for (const unit of units) {
    if (unit.firstVisible) {
      return unit.firstVisible
    }
  }

  return null
}

function isWhitespace(value: string | null): boolean {
  return value !== null && /\s/u.test(value)
}

function startsWithWhitespace(value: string): boolean {
  return value.length > 0 && isWhitespace(value[0])
}

function endsWithWhitespace(value: string): boolean {
  return value.length > 0 && isWhitespace(value[value.length - 1])
}
