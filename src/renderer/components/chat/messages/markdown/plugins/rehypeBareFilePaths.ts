import type { Element, Root, RootContent, Text } from 'hast'
import type { Plugin } from 'unified'

import { type BareFilePathPlatform, findBareFilePathMatches } from '@shared/utils/bareFilePaths'

export { type BareFilePathMatch, type BareFilePathPlatform, findBareFilePathMatches } from '@shared/utils/bareFilePaths'

export const BARE_FILE_PATH_PROPERTY = 'cherryBareFilePath'

const SKIPPED_ELEMENTS = new Set([
  'a',
  'button',
  'code',
  'input',
  'kbd',
  'math',
  'option',
  'pre',
  'samp',
  'script',
  'select',
  'span',
  'style',
  'svg',
  'textarea'
])
function createMarker(path: string): Element {
  return {
    type: 'element',
    tagName: 'span',
    properties: { [BARE_FILE_PATH_PROPERTY]: path },
    children: [{ type: 'text', value: path }]
  }
}

function isSkippedElement(node: Element): boolean {
  if (SKIPPED_ELEMENTS.has(node.tagName)) return true
  // hast types className as Array<string>, but parsed trees carry any runtime shape; narrow from unknown.
  const className: unknown = node.properties?.className
  const classes = Array.isArray(className) ? className : typeof className === 'string' ? className.split(/\s+/) : []
  return classes.some((value) => typeof value === 'string' && value.startsWith('katex'))
}

function splitTextNode(node: Text, platform: BareFilePathPlatform): RootContent[] {
  const matches = findBareFilePathMatches(node.value, platform)
  if (matches.length === 0) return [node]

  const children: RootContent[] = []
  let cursor = 0
  for (const match of matches) {
    if (match.start > cursor) children.push({ type: 'text', value: node.value.slice(cursor, match.start) })
    children.push(createMarker(match.path))
    cursor = match.end
  }
  if (cursor < node.value.length) children.push({ type: 'text', value: node.value.slice(cursor) })
  return children
}

function transformChildren(parent: Root | Element, platform: BareFilePathPlatform): void {
  const transformedChildren: RootContent[] = []

  for (const child of parent.children) {
    if (child.type === 'text') {
      transformedChildren.push(...splitTextNode(child, platform))
      continue
    }

    if (child.type === 'element') {
      if (child.properties?.[BARE_FILE_PATH_PROPERTY] !== undefined || isSkippedElement(child)) {
        transformedChildren.push(child)
        continue
      }
      transformChildren(child, platform)
    }
    transformedChildren.push(child)
  }

  parent.children = transformedChildren
}

interface RehypeBareFilePathsOptions {
  platform: BareFilePathPlatform
}

export const rehypeBareFilePaths: Plugin<[RehypeBareFilePathsOptions], Root> = ({ platform }) => {
  return (tree) => transformChildren(tree, platform)
}
