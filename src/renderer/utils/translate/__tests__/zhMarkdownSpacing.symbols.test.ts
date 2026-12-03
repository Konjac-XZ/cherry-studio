import { describe, expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('symbols attached to words and quantities in Markdown prose', () => {
  it.each([
    ['请@Alice看看。', '请 @Alice 看看。'],
    ['请@alice_01确认。', '请 @alice_01 确认。'],
    ['请@张三确认。', '请 @张三确认。'],
    ['关注#中文API话题。', '关注 #中文API话题。'],
    ['关注#CherryStudio话题。', '关注 #CherryStudio 话题。'],
    ['修复#123之后合并。', '修复 #123 之后合并。'],
    ['用C++和C#开发，参考F#教程。', '用 C++ 和 C# 开发，参考 F# 教程。'],
    ['到达90％以后。', '到达 90％ 以后。'],
    ['超过90&#37;的部分。', '超过 90&#37; 的部分。'],
    ['超过90&percnt;的部分。', '超过 90&percnt; 的部分。'],
    [String.raw`超过90\%的部分。`, String.raw`超过 90\% 的部分。`],
    ['超过**90%**的部分。', '超过 **90%** 的部分。'],
    ['超过**90**%的部分。', '超过 **90**% 的部分。'],
    ['超过[90%](https://example.com)的部分。', '超过 [90%](https://example.com) 的部分。'],
    ['请**@Alice**看看。', '请 **@Alice** 看看。'],
    ['查看**C++**教程。', '查看 **C++** 教程。'],
    ['温度-5℃左右。', '温度 -5℃ 左右。'],
    ['测量20°C后旋转90°。', '测量 20°C 后旋转 90°。'],
    ['上升±5%后回落至5‰。', '上升 ±5% 后回落至 5‰。'],
    ['起价¥20，另付€5或£4。', '起价 ¥20，另付 €5 或 £4。'],
    ['价格$20起。', '价格 $20 起。'],
    ['兼容Windows®系统，使用OpenAI™服务。', '兼容 Windows® 系统，使用 OpenAI™ 服务。']
  ])('spaces %s at its prose boundaries', (source, expected) => {
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(expected)).toBe(expected)
  })

  it.each([
    ['联系alice@example.com处理。', '联系 alice@example.com 处理。'],
    ['请看[账号](https://example.com/@alice#feed)后回复。', '请看[账号](https://example.com/@alice#feed)后回复。'],
    ['使用AT&T服务，采用A/B测试。', '使用 AT&T 服务，采用 A/B 测试。'],
    ['计算$x+1$后继续。', '计算 $x+1$ 后继续。'],
    ['写作`C#`开发。', '写作 `C#` 开发。'],
    ['# API更新\n\n采用中文/英文混排。', '# API 更新\n\n采用中文/英文混排。'],
    ['标签:说明(中文)!下一句。', '标签:说明(中文)!下一句。']
  ])('preserves the symbol syntax in %s', (source, expected) => {
    expect(normalizeZhMarkdownTextSpacing(source)).toBe(expected)
  })
})
