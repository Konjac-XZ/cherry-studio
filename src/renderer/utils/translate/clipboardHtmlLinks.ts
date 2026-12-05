import type TurndownService from 'turndown'

const SUPPORTED_PROTOCOLS = new Set(['http:', 'https:', 'ftp:', 'file:', 'mailto:', 'tel:'])
const RASTER_DATA_URL = /^data:image\/(?:png|jpeg|gif|webp|bmp|avif);base64,[a-z0-9+/=]+$/i
const BLOCK_LINK_WRAPPERS = 'address,article,aside,div,footer,header,main,nav,p,pre,section,table'
const HEADINGS = 'h1,h2,h3,h4,h5,h6'

function linkDestination(value: string, image: boolean, base: URL | null): string | undefined {
  const trimmed = value.trim()
  if (!trimmed || /\p{Cc}/u.test(trimmed)) return undefined
  if (image && RASTER_DATA_URL.test(trimmed)) return trimmed

  const absolute = URL.parse(trimmed)
  if (absolute) return SUPPORTED_PROTOCOLS.has(absolute.protocol) ? trimmed : undefined
  if (!base || trimmed.startsWith('#')) return trimmed

  const resolved = URL.parse(trimmed, base)
  return resolved ? (SUPPORTED_PROTOCOLS.has(resolved.protocol) ? resolved.href : undefined) : trimmed
}

function formatDestination(destination: string): string {
  const escaped = destination.replace(/&(?=[#a-z\d]{1,32};)/gi, '&amp;').replaceAll('\\', '%5C')
  return /[\s()<>]/.test(escaped) ? `<${escaped.replaceAll('<', '%3C').replaceAll('>', '%3E')}>` : escaped
}

function imageLabel(node: HTMLElement): string {
  const label = node.getAttribute('alt') || node.getAttribute('title') || 'img'
  return label.replace(/[\\[\]]/g, '\\$&').replace(/[\r\n]/g, ' ')
}

export function applyClipboardHtmlLinkRules(service: TurndownService, sourceUrl: string, lineBreak: string): void {
  const parsedBase = URL.parse(sourceUrl)
  const base = parsedBase && SUPPORTED_PROTOCOLS.has(parsedBase.protocol) ? parsedBase : null

  service.addRule('clipboardLink', {
    filter: ['a', 'img'],
    replacement: (content, node) => {
      const image = node.tagName === 'IMG'
      if (node.closest('code,pre')) return content

      let label = image ? imageLabel(node) : content
      if (!image) {
        if (!label.trim() || node.querySelector(BLOCK_LINK_WRAPPERS)) return label
        if (node.querySelector(HEADINGS)) label = label.trim().replace(/^#{1,6} /gm, '')
        if (node.querySelector('blockquote')) label = label.trim().replace(/^> ?/gm, '')
        if (node.querySelector('li')) label = label.trim().replace(/^\s*(?:- |\d+\. )/gm, '')
        if (label.trim().includes('\n\n') || label.includes(lineBreak + lineBreak)) return content
      }

      const destination = linkDestination(node.getAttribute(image ? 'src' : 'href') ?? '', image, base)
      if (!destination) return label

      const text = label.trim()
      if (!image && text === destination && /^https?:\/\//.test(destination)) return label

      const start = label.length - label.trimStart().length
      const end = start + text.length
      return `${label.slice(0, start)}${image ? '!' : ''}[${text}](${formatDestination(destination)})${label.slice(end)}`
    }
  })
}
