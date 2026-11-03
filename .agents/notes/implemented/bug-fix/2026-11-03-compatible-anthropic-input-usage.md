# Agent Note: Compatible Anthropic usage excludes cache tokens from prompt_tokens

Status: implemented

English | [中文](2026-11-03-compatible-anthropic-input-usage.zh.md)

## Problem

A compatible endpoint returns native Anthropic usage alongside OpenAI aliases. An observed response has `input_tokens = prompt_tokens = 4`, `cache_creation_input_tokens = 1271`, `cache_read_input_tokens = 0`, and `output_tokens = completion_tokens = 1500`. Its `total_tokens = 1504` also omits cache creation. The compatible SDK reads `prompt_tokens` as total input. Existing normalization rejects cache buckets larger than that total, so both message details and the captured billing record lose the cache write.

## Decision

`withRawAnthropicCacheUsage` in `src/main/ai/runtime/aiSdk/params/features/gatewayUsageNormalize.ts` recognizes an explicit uncached alias when finite, nonnegative raw `input_tokens` equals both raw `prompt_tokens` and the adapter's input total. It constructs total input from uncached input plus cache reads and cache writes before billing capture and UI projection. Existing reconciliation remains responsible for totals that already include cache buckets and for ambiguous raw payloads.

Native cache fields are authoritative in this case. `cache_write_tokens` and `cache_read_tokens` are aliases, and `cache_creation` contains lifetime subdivisions; adding them again would duplicate usage. The example therefore records input 1275, output 1500, total 2775, uncached 4, cache reads 0, and cache writes 1271. Cost calculation receives the separate buckets instead of charging the entire input as uncached. Raw usage remains unchanged.

## Alternatives considered

- Add cache buckets to every prompt total: rejected because normal gateway and native Anthropic totals already include them.
- Reject every cache bucket larger than the adapter's total: rejected because the observed uncached-only alias makes that comparison invalid.
- Fix only the displayed number: rejected because persistent usage and local cost estimates would remain wrong.

## Consequences

The correction applies to future invocations with explicit native-field evidence. It is idempotent and preserves inclusive totals. Historical usage records remain unchanged; repairing them requires original response evidence rather than guesses from message length. Local cost estimates still depend on the configured pricing snapshot.

## Verification

- Regression — `node node_modules/vitest/vitest.mjs run --project main src/main/ai/runtime/aiSdk/params/features/__tests__/gatewayUsageNormalize.test.ts src/main/ai/hooks/__tests__/gatewayUsageCapture.integration.test.ts src/main/ai/hooks/__tests__/billingHook.test.ts src/main/ai/utils/__tests__/usageNormalize.test.ts`: 43 tests pass, covering cache writes, reads, mixed buckets smaller than uncached input, idempotence, inclusive totals, and streaming/non-streaming billing capture through the real compatible SDK with a local response fixture.
- Changed-file Oxlint, ESLint, Oxfmt, and `git diff --check` pass. The non-emitting node type check exhausts Node's default heap before producing diagnostics. Documentation checks pass except the pre-existing generated source-index mismatch for the translation module; that unrelated index remains unchanged. No build, deployment, live-provider request, or historical-record repair is performed.
