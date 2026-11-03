# Agent Note: 兼容端点的 Anthropic 用量在 prompt_tokens 中遗漏缓存 Token

Status: implemented

[English](2026-11-03-compatible-anthropic-input-usage.md) | 中文

## 问题

某个兼容端点同时返回 Anthropic 原生用量和 OpenAI 别名。实际响应包含 `input_tokens = prompt_tokens = 4`、`cache_creation_input_tokens = 1271`、`cache_read_input_tokens = 0` 和 `output_tokens = completion_tokens = 1500`。其中 `total_tokens = 1504` 也遗漏了缓存创建量。兼容 SDK 将 `prompt_tokens` 作为总输入，现有归一化逻辑又拒绝了大于该总量的缓存分项，导致消息详情和采集的计费记录都丢失了缓存写入量。

## 决定

`src/main/ai/runtime/aiSdk/params/features/gatewayUsageNormalize.ts` 中的 `withRawAnthropicCacheUsage` 识别明确的未缓存别名：原始 `input_tokens` 必须是有限非负数，并且同时等于原始 `prompt_tokens` 和适配器的总输入。在计费采集和 UI 投影之前，将未缓存输入、缓存读取和缓存写入相加得到总输入。已经包含缓存分项的总量以及无法明确判断的原始载荷仍由现有协调逻辑处理。

此时以原生缓存字段为准。`cache_write_tokens` 和 `cache_read_tokens` 是别名，`cache_creation` 是按有效期划分的细分项；再次相加会重复计数。因此示例应记录输入 1275、输出 1500、合计 2775、未缓存 4、缓存读取 0、缓存写入 1271。费用计算接收独立分项，而不是将全部输入按未缓存输入计价。原始用量保持不变。

## 考虑过的替代方案

- 对所有提示词总量都加上缓存分项：否决，因为正常网关和 Anthropic 原生总量已经包含这些分项。
- 拒绝所有大于适配器总量的缓存分项：否决，因为实际响应中的未缓存别名使该比较失效。
- 只修正显示数字：否决，因为持久化用量和本地费用估算仍然错误。

## 后果

修正适用于后续具有明确原生字段证据的调用。处理具有幂等性，并保留已包含缓存的总量。历史用量记录保持不变；修复历史记录需要原始响应证据，不能根据消息长度猜测。本地费用估算仍取决于配置的价格快照。

## 验证

- Regression — `node node_modules/vitest/vitest.mjs run --project main src/main/ai/runtime/aiSdk/params/features/__tests__/gatewayUsageNormalize.test.ts src/main/ai/hooks/__tests__/gatewayUsageCapture.integration.test.ts src/main/ai/hooks/__tests__/billingHook.test.ts src/main/ai/utils/__tests__/usageNormalize.test.ts`：43 项测试通过，覆盖缓存写入、读取、缓存分项小于未缓存输入的混合情况、幂等性、已包含缓存的总量，以及通过真实兼容 SDK 和本地响应样本验证的流式／非流式计费采集。
- 修改文件的 Oxlint、ESLint、Oxfmt 和 `git diff --check` 通过。不生成代码的 node 类型检查在输出诊断前耗尽了 Node 默认堆内存。文档检查通过，但翻译模块原有的生成来源索引不一致除外；该无关索引保持不变。未执行构建、部署、真实服务商请求或历史记录修复。
