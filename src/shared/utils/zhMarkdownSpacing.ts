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

type InlineSpacingUnit = {
  end: number
  firstVisible: string | null
  lastVisible: string | null
  raw: string
  start: number
  visibleText: string
}

type TextSpacingToken = {
  firstVisible: string | null
  lastVisible: string | null
  raw: string
  visibleText: string
}

const CONTAINER_TYPES = new Set(['heading', 'paragraph', 'tableCell'])
const OPAQUE_INLINE_NODE_TYPES = new Set(['break', 'image', 'imageReference', 'inlineCode', 'inlineMath'])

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
const WESTERN_PATTERN = /[\p{Script=Latin}0-9]/u
const SEMANTIC_CHARACTER = new RegExp(`${CJK_PATTERN.source}|${WESTERN_PATTERN.source}`, 'u')
const SEMANTIC_CHARACTERS = new RegExp(SEMANTIC_CHARACTER.source, 'gu')
const CJK_BOUNDARY = String.raw`${CJK_PATTERN.source}\p{M}*`
const WESTERN_BOUNDARY = String.raw`(?:${WESTERN_PATTERN.source}\p{M}*|[0-9]%)`
const SPACING_BOUNDARY = new RegExp(
  `(?=(?:\\*\\*)?${WESTERN_PATTERN.source})(?<=${CJK_BOUNDARY})|(?=${CJK_PATTERN.source})(?<=${WESTERN_BOUNDARY})`,
  'gu'
)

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
    const originalStructure = markdownStructure(root)
    if (markdownStructure(spacedTree) === originalStructure) return spaced

    const safeEdits = keepEditsInUnchangedBlocks(root.children, spacedTree.children, edits)
    if (safeEdits.length === 0 || safeEdits.length === edits.length) return markdown
    const safeSpacing = applyOffsetEdits(markdown, safeEdits)
    return markdownStructure(parsePostProcessingMarkdown(safeSpacing)) === originalStructure ? safeSpacing : markdown
  } catch {
    return markdown
  }
}

function keepEditsInUnchangedBlocks(
  originalBlocks: MarkdownNode[],
  spacedBlocks: MarkdownNode[],
  edits: OffsetEdit[]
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
      markdownStructure(block) === markdownStructure(spacedBlock)
    ) {
      for (let index = firstEdit; index < editIndex; index++) accepted.push(edits[index])
    }
  }
  return accepted
}

function hasFragmentLinks(node: MarkdownNode): boolean {
  return Boolean(
    node.url?.startsWith('#') ||
    (node.type === 'html' && /\bhref\s*=\s*['"]?#/iu.test(node.value ?? '')) ||
    node.children?.some(hasFragmentLinks)
  )
}

function markdownStructure(node: MarkdownNode): string {
  return JSON.stringify(node, function (key, value) {
    if (key === 'position' || key === 'data') return undefined
    if (key === 'children') {
      const children: MarkdownNode[] = []
      for (const child of value as MarkdownNode[]) {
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
      firstVisible: findFirstVisibleChar(raw),
      lastVisible: findLastVisibleChar(raw),
      raw,
      start: nodeRange.start,
      visibleText: raw
    }
  }

  let raw = ''
  let cursor = nodeRange.start
  let previousVisibleUnit: InlineSpacingUnit | null = null

  for (const childUnit of childUnits) {
    if (cursor <= childUnit.start) {
      const gap = markdown.slice(cursor, childUnit.start)
      raw += isProtectedOffsetRange(cursor - 1, childUnit.start + 1, protectedRanges)
        ? gap
        : normalizeInlineSlotGap(gap, previousVisibleUnit, childUnit)
    }

    raw += childUnit.raw
    cursor = childUnit.end

    if (childUnit.firstVisible) previousVisibleUnit = childUnit
    else if (endsWithWhitespace(childUnit.raw) || /^<br\b[^>]*>$/iu.test(childUnit.raw)) previousVisibleUnit = null
  }

  if (cursor < nodeRange.end) {
    raw += markdown.slice(cursor, nodeRange.end)
  }

  return {
    end: nodeRange.end,
    firstVisible: findFirstVisibleChild(childUnits),
    lastVisible: findLastVisibleChild(childUnits),
    raw,
    start: nodeRange.start,
    visibleText: childUnits.map((childUnit) => childUnit.visibleText).join('')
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

  const visible = node.value && raw.includes('&') ? node.value : spaced
  return {
    end: nodeRange.end,
    firstVisible: findFirstVisibleChar(visible),
    lastVisible: findLastVisibleChar(visible),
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

function shouldInsertSpaceBetween(leftVisible: string, rightVisible: string): boolean {
  return (
    (CJK_PATTERN.test(leftVisible) && WESTERN_PATTERN.test(rightVisible)) ||
    (WESTERN_PATTERN.test(leftVisible) && CJK_PATTERN.test(rightVisible))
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
    if (!lastRange || range.start > lastRange.end) {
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
    firstVisible: findFirstVisibleChar(spaced),
    lastVisible: findLastVisibleChar(spaced),
    raw: spaced,
    visibleText: spaced
  }
}

function buildAtomTextToken(raw: string): TextSpacingToken {
  if (raw.startsWith('&') && raw.endsWith(';')) {
    const visibleText = decodeMarkdownCharacterReference(raw)
    if (visibleText !== raw) {
      return {
        firstVisible: findFirstVisibleChar(visibleText),
        lastVisible: findLastVisibleChar(visibleText),
        raw,
        visibleText
      }
    }
  }
  return buildTextSpacingToken(raw, raw)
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

function findFirstVisibleChar(text: string): string | null {
  return text.match(/\S/u)?.[0] ?? null
}

function findLastVisibleChar(text: string): string | null {
  return text.match(/([^\s\p{M}])\p{M}*\s*$/u)?.[1] ?? null
}

function findFirstAtomBoundaryChar(text: string): string | null {
  return text.match(SEMANTIC_CHARACTER)?.[0] ?? findFirstVisibleChar(text)
}

function findLastAtomBoundaryChar(text: string): string | null {
  return text.match(SEMANTIC_CHARACTERS)?.at(-1) ?? findLastVisibleChar(text)
}

function findFirstVisibleChild(units: InlineSpacingUnit[]): string | null {
  for (const unit of units) {
    if (unit.firstVisible) {
      return unit.firstVisible
    }
  }

  return null
}

function findLastVisibleChild(units: InlineSpacingUnit[]): string | null {
  for (let index = units.length - 1; index >= 0; index -= 1) {
    if (units[index].lastVisible) {
      return units[index].lastVisible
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
