---
description: Text translation planning and streaming flow, including model freezing, persistence, source language, and trace ownership
sources:
  - src/shared/ipc/schemas/translate.ts
  - src/main/ipc/handlers/translate.ts
  - src/main/services/translate/translateService.ts
  - src/shared/data/preference/preferenceSchemas.ts
  - src/renderer/utils/translate/translateText.ts
  - src/main/services/translate/forkTranslateListeners.ts
  - src/main/services/translate/forkTranslatePolicy.ts
  - src/main/services/translate/translateRequestOptions.ts
  - src/main/data/translateLanguagePreferences.ts
  - src/renderer/components/translate/TranslateSettings.tsx
  - src/renderer/components/translate/useTranslateReasoningEffort.ts
  - src/renderer/pages/home/messages/homeMessageListAdapter.tsx
---

# Text Translation

This document covers one-shot text translation through `translate.open`.
PDF translation uses the separate `translate.pdf.*` routes and
`PdfTranslationService`.

## Active flow

```text
Renderer caller
  -> translate.plan({ targetLangCode, operation })
       `-> freeze modelId for the run
  -> subscribe to ai.stream.* for a renderer-generated translate:* streamId
  -> translate.open({ streamId, text, targetLangCode, operation, modelId, ...optional ownership fields })
       -> translateService.open
       -> AiStreamManager.streamPrompt
       -> WebContentsListener (+ optional persistence and trace listeners)
       -> ai.stream.chunk / done / error
```

TranslatePage can run a polish stage followed by translation while reusing its
frozen model and trace container. Selection and message translation use the
same helper; Home persists the returned text through its chat write boundary.

## Ownership

The responsibilities deliberately split at the renderer/Main boundary:

| Owner | Responsibility |
|---|---|
| Renderer caller | Preprocess the authoritative source, choose the operation, and decide whether message persistence or tracing applies |
| `translateText` | Plan/freeze the model, generate a stream ID, subscribe before opening, accumulate chunks, and bridge abort |
| `translate.open` handler | Validate the managed-window sender and delegate to the service |
| `translateService` | Validate the stream ID and target language, then open the prompt stream as a utility task |
| `forkTranslatePolicy` | Resolve the frozen or directional model, build the prompt, and apply glossary and model sampling rules |
| `forkTranslateListeners` | Attach optional tracing and message persistence to the stream |
| `AiStreamManager` | Run the prompt stream and deliver chunks through the listener stack |

`translateService` is a direct-import singleton because it owns no long-lived
resource or persistent side effect. The lifecycle-owned `IpcApiService` owns
the persistent IPC registration.

## IPC contract

`translate.plan` accepts a concrete target language and an optional `operation`
(`translate` or `polish`). It returns the frozen model identity and
`usesTemporaryPrompt`, which indicates that the resolved request applies a
nonempty temporary prompt.

`translate.open` requires three transport fields and accepts the local ownership
superset:

```ts
ipcApi.request('translate.open', {
  streamId,
  text,
  targetLangCode,
  operation,
  modelId,
  messageId,
  sourceLangCode,
  traceTopicId,
  traceId
})
```

- `streamId` is renderer-generated and must start with `translate:`. The
  namespace prevents collisions with real chat topic IDs when abort uses
  `ai.stream.abort({ topicId: streamId })`.
- `targetLangCode` must be a concrete configured language, not `unknown`.
- `operation` defaults to translation. `modelId`, when present, must remain an
  eligible model rather than silently switching during a staged run.
- `messageId` opts into Main-side `data-translation` persistence;
  `sourceLangCode` is copied into that part when supplied.
- `traceId` is valid only with a canonical `translate:<uuid>` `traceTopicId`.
- The renderer subscribes to `ai.stream.chunk`, `ai.stream.done`, and
  `ai.stream.error` before it calls `translate.open`, because Main starts the
  stream synchronously.
- On caller cancellation, the renderer unsubscribes and rejects with
  `AbortError` before sending `ai.stream.abort` to stop the provider request.

## Model parameters

The IPC handler delegates to `translateService`. The fork policy reads directional
models, prompts, and separate translation and polish custom parameters from Main-side
Preference. Explicit provider reasoning parameters override the operation's
auto-disable switch. Otherwise, auto-disable requests `none`: turn thinking off
when supported, or select the lowest declared effort.

The existing custom-parameter editor remains the active configuration surface.
Temperature and top-p use the shared model sampling gates; `top_p` is normalized
to `topP`, with explicit `topP` taking precedence if both are present. Other
provider parameters remain explicit overrides. As in upstream, the gates use
the model's declared reasoning vocabulary; endpoint-specific and custom provider
reasoning are resolved later by the AI pipeline.

Text translation uses the same utility-task access policy as language detection.
It can use the built-in free model without signing in when that model is selected.

## Home message persistence

Home chat owns the message projection through its existing chat write boundary:

1. `homeMessageListAdapter.translateMessage` aborts any older translation for
   the same message.
2. It writes an empty `data-translation` part so the loading UI has a committed
   target.
3. Each accumulated response replaces that part through
   `ChatWrite.editMessage`; updates are serialized so a slower write cannot
   overwrite a later chunk.
4. Completion, failure, and cancellation wait for pending writes. Cancellation
   preserves nonempty text already persisted. Failure or cancellation without
   persisted text removes the translation part while the controller still owns it.

This active path does not pass `messageId` to Main. Starting a new translation
replaces the previous translation; failure does not restore that older result.

The optional `messageId` contract uses `TranslationBackend` to replace a
message part on success and discard paused or failed output. Home renders
translation through its normal message parts and owns the writes described above.

Translate history is owned separately by the Translate page after preprocessing:
the stored source is the authoritative processed source, not the raw clipboard
value. `translate.open` does not write `translate_history` rows.

Deleting a custom language repairs saved selections that refer to it before
removing it from the catalog. A deleted native language is cleared, so the
existing native-language fallback applies.

## Validation

- `src/renderer/utils/translate/__tests__/translateText.test.ts` covers stream
  IDs, planning, frozen models, chunk accumulation, terminal events, errors,
  and abort.
- `src/main/ai/streamManager/persistence/backends/__tests__/TranslationBackend.test.ts`
  covers message-part replacement and discard-on-cancel.
- `src/main/services/translate/__tests__/translateService.test.ts` covers
  directional and frozen models, prompt expansion, request validation, utility
  stream dispatch, persistence, and trace ownership.
- `src/main/services/translate/__tests__/translateRequestOptions.test.ts` covers
  operation parameters and sampling gates.
- `src/renderer/pages/home/messages/__tests__/homeMessageListAdapter.test.tsx`
  covers keeping the translation active until its final write settles and
  cancelling before the message query refreshes.
- `src/main/ipc/handlers/__tests__/translate.test.ts` covers sender resolution
  and handler delegation.
