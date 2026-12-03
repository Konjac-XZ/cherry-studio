import { describe, expect, it } from 'vitest'

import { normalizeZhMarkdownTextSpacing } from '@shared/utils/zhMarkdownSpacing'

describe('mentions, hashtags, and issue numbers', () => {
  it.each([
    ['请@Alice看看。', '请 @Alice 看看。'],
    ['请@alice_01确认。', '请 @alice_01 确认。'],
    ['请@张三确认。', '请 @张三确认。'],
    ['关注#中文API话题。', '关注 #中文API话题。'],
    ['关注#CherryStudio话题。', '关注 #CherryStudio 话题。'],
    ['修复#123之后合并。', '修复 #123 之后合并。'],
    ['请@alice-smith确认。', '请 @alice-smith 确认。'],
    ['关注#build-tools动态。', '关注 #build-tools 动态。'],
    [String.raw`请\@alice确认。`, String.raw`请 \@alice 确认。`],
    ['查看&#35;123进展。', '查看 &#35;123 进展。'],
    ['联系@alice-张三确认。', '联系 @alice-张三确认。'],
    ['关注#API_教程更新。', '关注 #API_教程更新。'],
    ['请@cafe\u0301确认。', '请 @cafe\u0301 确认。'],
    ['关注#中文.API恢复。', '关注 #中文.API恢复。'],
    ['关注&num;中文API话题。', '关注 &num;中文API话题。'],
    ['关注#build.tools更新。', '关注 #build.tools 更新。']
  ])('spaces the social token in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })
})

describe('programming language names', () => {
  it.each([
    ['用C++和C#开发，参考F#教程。', '用 C++ 和 C# 开发，参考 F# 教程。'],
    ['查阅C++17规范和C++/C#教程。', '查阅 C++17 规范和 C++/C# 教程。'],
    [String.raw`用C\#写代码。`, String.raw`用 C\# 写代码。`],
    ['用C&#35;写代码。', '用 C&#35; 写代码。'],
    [String.raw`用C\+\+开发。`, String.raw`用 C\+\+ 开发。`],
    ['用C&plus;&plus;开发。', '用 C&plus;&plus; 开发。']
  ])('spaces the language name in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })
})

describe('percentages', () => {
  it.each([
    ['到达90％以后。', '到达 90％ 以后。'],
    ['超过90&#37;的部分。', '超过 90&#37; 的部分。'],
    ['超过90&percnt;的部分。', '超过 90&percnt; 的部分。'],
    [String.raw`超过90\%的部分。`, String.raw`超过 90\% 的部分。`],
    ['收益率+5&#37;以后回落。', '收益率 +5&#37; 以后回落。'],
    ['收益率-5.5&percnt;以后回升。', '收益率 -5.5&percnt; 以后回升。'],
    ['范围5%-10%之间。', '范围 5%-10% 之间。'],
    ['高达90&#xFF05;之后。', '高达 90&#xFF05; 之后。'],
    ['比例90&percnt;&#20013;文。', '比例 90&percnt; &#20013;文。'],
    ['比例为90&nbsp;%以上。', '比例为 90&nbsp;% 以上。'],
    ['比例为90\u202f%以后。', '比例为 90\u202f% 以后。'],
    ['计算比例.5%即可。', '计算比例 .5% 即可。']
  ])('keeps the percentage together in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })
})

describe('signed quantities and units', () => {
  it.each([
    ['温度-5℃左右。', '温度 -5℃ 左右。'],
    ['测量20°C后旋转90°。', '测量 20°C 后旋转 90°。'],
    ['上升±5%后回落至5‰。', '上升 ±5% 后回落至 5‰。'],
    ['温度-3.5°C左右。', '温度 -3.5°C 左右。'],
    ['温度−.5°C左右。', '温度 −.5°C 左右。'],
    [String.raw`温度\-5℃左右。`, String.raw`温度 \-5℃ 左右。`],
    ['温度&minus;5℃左右。', '温度 &minus;5℃ 左右。'],
    ['旋转90&deg;之后。', '旋转 90&deg; 之后。']
  ])('keeps the quantity together in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })
})

describe('currency amounts', () => {
  it.each([
    ['起价¥20，另付€5或£4。', '起价 ¥20，另付 €5 或 £4。'],
    ['价格$20起。', '价格 $20 起。'],
    [String.raw`报价\$20起。`, String.raw`报价 \$20 起。`],
    ['报价&#36;20起。', '报价 &#36;20 起。'],
    ['启动资金￥-5万元。', '启动资金 ￥-5 万元。'],
    ['金额$1,200.00起。', '金额 $1,200.00 起。'],
    ['起价&yen;20，另付&euro;5或&pound;4。', '起价 &yen;20，另付 &euro;5 或 &pound;4。'],
    ['标价200€左右。', '标价 200€ 左右。'],
    ['报价＄20元。', '报价 ＄20 元。'],
    ['标价₩5000入手。', '标价 ₩5000 入手。'],
    ['金额€\u00a020左右。', '金额 €\u00a020 左右。']
  ])('keeps the amount together in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })
})

describe('punctuation and other symbols', () => {
  it.each([
    ['兼容Windows®系统，使用OpenAI™服务。', '兼容 Windows® 系统，使用 OpenAI™ 服务。'],
    ['联系alice@example.com处理。', '联系 alice@example.com 处理。'],
    ['使用AT&T服务，采用A/B测试。', '使用 AT&T 服务，采用 A/B 测试。'],
    ['标签:说明(中文)!下一句。', '标签:说明(中文)!下一句。']
  ])('preserves punctuation and token spelling in %s', (source, expected) => {
    const result = normalizeZhMarkdownTextSpacing(source)
    expect(result).toBe(expected)
    expect(normalizeZhMarkdownTextSpacing(result)).toBe(result)
  })
})

describe('long numeric text', () => {
  it('processes long digit data without a slow escaped-percent scan', () => {
    const digits = '7'.repeat(40_000)
    const start = performance.now()
    expect(normalizeZhMarkdownTextSpacing(`校验值${digits}结束。`)).toBe(`校验值 ${digits} 结束。`)
    expect(performance.now() - start).toBeLessThan(750)
  })
})
