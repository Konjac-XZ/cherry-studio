import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.unmock('@cherrystudio/ui')

import { ComposerToolRuntimeProvider } from '@renderer/components/composer/ComposerToolRuntime'
import { QuickPanelProvider } from '@renderer/components/QuickPanel'
import { composeLocale } from '@renderer/i18n/composeLocale'
import customEnglish from '@renderer/i18n/custom-locales/en-us.json'
import english from '@renderer/i18n/locales/en-us.json'
import { TopicType, type Topic } from '@renderer/types/topic'
import { createUniqueModelId } from '@shared/data/types/model'

import { ComposerToolbarShortcuts } from '../../shared/ComposerToolbarShortcuts'
import { useManualChatCompaction } from '../useManualChatCompaction'

const { request } = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('@renderer/ipc', () => ({ ipcApi: { request } }))
const i18n = createInstance()
await i18n.init({
  lng: 'en-US',
  resources: { 'en-US': { translation: composeLocale(english, customEnglish) } },
  keySeparator: false,
  interpolation: { escapeValue: false }
})
const topic = { id: 'topic', activeNodeId: 'm6' } as Topic

function Harness({
  currentTopic = topic,
  disabled = false,
  noModel = false,
  pinned = false
}: {
  currentTopic?: Topic
  disabled?: boolean
  noModel?: boolean
  pinned?: boolean
}) {
  const compact = useManualChatCompaction({
    topic: currentTopic,
    modelId: noModel ? undefined : createUniqueModelId('p', 'm'),
    disabled
  })
  return (
    <>
      {pinned ? (
        <QuickPanelProvider>
          <ComposerToolRuntimeProvider actions={{ addNewTopic: () => {}, onTextChange: () => {} }}>
            <ComposerToolbarShortcuts
              scope={TopicType.Chat}
              pinnedIds={[compact.tool.id]}
              customTools={[compact.tool]}
              isModelUnavailable={noModel}
              onPinnedIdsChange={() => {}}
              onResetPinnedIds={() => {}}
              isDefault
              customizeOpen={false}
              onCustomizeOpenChange={() => {}}
            />
          </ComposerToolRuntimeProvider>
        </QuickPanelProvider>
      ) : (
        <button type="button" onClick={() => compact.tool.onSelect({})} disabled={compact.tool.disabled === true}>
          Open compact
        </button>
      )}
      {compact.dialog}
    </>
  )
}
const view = (props: Parameters<typeof Harness>[0] = {}) => (
  <I18nextProvider i18n={i18n}>
    <Harness {...props} />
  </I18nextProvider>
)

describe('manual compaction dialog', () => {
  beforeEach(() => {
    request.mockReset().mockResolvedValue({ status: 'done', foldedMessages: 3, keptMessages: 3 })
  })

  it('submits the chosen count as a standalone command, shows progress, then the result', async () => {
    let finish!: (value: unknown) => void
    request.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const user = userEvent.setup()
    render(view())
    await user.click(screen.getByRole('button', { name: 'Open compact' }))
    expect(screen.getByRole('dialog', { name: 'Compact context' })).not.toHaveAccessibleDescription()
    expect(screen.queryByText(/^Only earlier messages in this branch/)).not.toBeInTheDocument()
    expect(screen.queryByText(/^Restore removes summaries from the current context/)).not.toBeInTheDocument()
    const count = screen.getByRole('spinbutton', { name: 'Recent messages to keep' })
    await user.clear(count)
    await user.type(count, '3')
    await user.click(screen.getByRole('button', { name: 'Compact' }))
    expect(request).toHaveBeenCalledWith('ai.chat.compact', {
      topicId: 'topic',
      anchorMessageId: 'm6',
      modelId: 'p::m',
      keepMessages: 3
    })
    expect(screen.getByRole('status')).toHaveTextContent('Compacting context')
    expect(screen.getByRole('button', { name: 'Compact' })).toBeDisabled()
    await act(async () => finish({ status: 'done', foldedMessages: 3, keptMessages: 3 }))
    expect(screen.getByRole('status')).toHaveTextContent('Messages summarized: 3. Kept unchanged: 3.')
  })

  it('accepts zero but rejects blank, negative and fractional retention counts', async () => {
    const user = userEvent.setup()
    render(view())
    await user.click(screen.getByRole('button', { name: 'Open compact' }))
    const count = screen.getByRole('spinbutton', { name: 'Recent messages to keep' })
    const submit = screen.getByRole('button', { name: 'Compact' })
    for (const value of ['', '-1', '1.5']) {
      await user.clear(count)
      if (value) await user.type(count, value)
      expect(submit).toBeDisabled()
    }
    await user.clear(count)
    await user.type(count, '0')
    expect(submit).toBeEnabled()
    await user.click(submit)
    expect(request).toHaveBeenCalledWith('ai.chat.compact', expect.objectContaining({ keepMessages: 0 }))
  })

  it('restores without a model or a valid retention count and refreshes the history', async () => {
    request.mockResolvedValue({ status: 'done', foldedMessages: 0, keptMessages: 6 })
    const user = userEvent.setup()
    render(view({ noModel: true }))
    await user.click(screen.getByRole('button', { name: 'Open compact' }))
    await user.clear(screen.getByRole('spinbutton', { name: 'Recent messages to keep' }))
    expect(screen.getByRole('button', { name: 'Compact' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Restore' }))
    expect(request).toHaveBeenCalledWith('ai.chat.restore_context', { topicId: 'topic', anchorMessageId: 'm6' })
    expect(await screen.findByRole('status')).toHaveTextContent('Original context restored.')
  })

  it('opens the pinned toolbar entry and restores without a selected model', async () => {
    request.mockResolvedValue({ status: 'done', foldedMessages: 0, keptMessages: 6 })
    const user = userEvent.setup()
    render(view({ noModel: true, pinned: true }))
    await user.click(screen.getByRole('button', { name: 'Compact context' }))
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Compact' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Restore' }))
    expect(request).toHaveBeenCalledWith('ai.chat.restore_context', { topicId: 'topic', anchorMessageId: 'm6' })
    expect(await screen.findByRole('status')).toHaveTextContent('Original context restored.')
  })

  it('reports restore no-op and errors without presenting a compaction result', async () => {
    request.mockResolvedValueOnce({ status: 'skipped' }).mockRejectedValueOnce(new Error('Restore failed'))
    const user = userEvent.setup()
    render(view())
    await user.click(screen.getByRole('button', { name: 'Open compact' }))
    await user.click(screen.getByRole('button', { name: 'Restore' }))
    expect(await screen.findByRole('status')).toHaveTextContent('no summaries to restore')
    await user.click(screen.getByRole('button', { name: 'Restore' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to restore context')
    expect(screen.queryByText(/Messages summarized:/)).not.toBeInTheDocument()
  })

  it.each([
    [{ status: 'skipped' }, 'No new messages to compact'],
    [{ status: 'blocked', reason: 'changed' }, 'The conversation changed']
  ])('explains a non-success result without claiming success: %j', async (result, message) => {
    request.mockResolvedValue(result)
    const user = userEvent.setup()
    render(view())
    await user.click(screen.getByRole('button', { name: 'Open compact' }))
    await user.click(screen.getByRole('button', { name: 'Compact' }))
    expect(await screen.findByText(new RegExp(message))).toBeVisible()
    expect(screen.queryByText(/Messages summarized:/)).not.toBeInTheDocument()
  })

  it('shows provider errors and allows another attempt', async () => {
    request.mockRejectedValueOnce(new Error('Provider offline'))
    const user = userEvent.setup()
    render(view())
    await user.click(screen.getByRole('button', { name: 'Open compact' }))
    await user.click(screen.getByRole('button', { name: 'Compact' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Provider offline')
    expect(screen.getByRole('button', { name: 'Compact' })).toBeEnabled()
  })

  it('does not show the old topic result after navigation', async () => {
    let finish!: (value: unknown) => void
    request.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        })
    )
    const user = userEvent.setup()
    const mounted = render(view())
    await user.click(screen.getByRole('button', { name: 'Open compact' }))
    await user.click(screen.getByRole('button', { name: 'Compact' }))
    mounted.rerender(view({ currentTopic: { ...topic, id: 'other' } }))
    await act(async () => finish({ status: 'done', foldedMessages: 3, keptMessages: 4 }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByText(/Messages summarized:/)).not.toBeInTheDocument()
  })
})
