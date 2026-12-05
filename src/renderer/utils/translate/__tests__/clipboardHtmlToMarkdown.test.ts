import { describe, expect, it } from 'vitest'

import { htmlToTranslateMarkdown } from '../clipboardHtmlToMarkdown'

describe('translate clipboard HTML conversion', () => {
  it.each([
    ['consecutive line breaks and rules', '<p>a<br><br>c</p><hr><p>next</p>', 'a\n\nc\n\n------\n\nnext'],
    ['line breaks in quotes', '<blockquote><p>a</p><p>b<br>c</p></blockquote>', '> a\n>\n> b\n> c'],
    [
      'nested ordered list indentation',
      '<ol start="99"><li>first<ul><li>nested</li></ul></li><li>second</li></ol>',
      '1. first\n   - nested\n2. second'
    ],
    [
      'wide table cells and escaped pipes',
      '<table><tr><th style="text-align:right">A</th><th>B</th></tr><tr><td>中</td><td>a | b</td></tr></table>',
      '|    A | B      |\n| ---: | ------ |\n|   中 | a \\| b |'
    ],
    [
      'syntax highlighting and embedded backticks in code blocks',
      '<pre class="language-js"><span>one()</span><br><span>```</span></pre>',
      '````js\none()\n```\n````'
    ],
    [
      'styled source whitespace and punctuation',
      '<div style="white-space:pre"><div>before</div><div>    const pattern = /a*b[0-9]+/;</div></div>',
      'before\n\n\u200b    const pattern = /a*b[0-9]+/;'
    ],
    [
      'inline emphasis and hidden markup',
      '<p><span style="font-weight: bold !important; font-weight: normal">bold</span> <s>plain</s> ' +
        '<del>deleted</del><span style="display:none">hidden</span></p><script>unexpected()</script>',
      '**bold** plain ~~deleted~~'
    ],
    [
      'relative images and link cards',
      '<base href="https://example.com/docs/page"><a href="article"><img src="./chart.png" alt="图表"><h2>Title</h2><p>Summary.</p></a>',
      '![图表](https://example.com/docs/chart.png)\n\n## Title\n\nSummary.'
    ],
    ['links without a content destination', '<a href="javascript:void(0)">label</a>', 'label']
  ])('preserves %s', (_name, html, expected) => {
    expect(htmlToTranslateMarkdown(html)).toBe(expected)
  })

  it('lets the caller fall back to text for oversized HTML', () => {
    expect(htmlToTranslateMarkdown('<span>'.repeat(50_001))).toBe('')
  })
})
