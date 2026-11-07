import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import en from '@renderer/i18n/locales/en-us.json'
import type { Topic } from '@renderer/types/topic'
import { createUniqueModelId } from '@shared/data/types/model'

import { useManualChatCompaction } from '../useManualChatCompaction'

const { request } = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('@renderer/ipc', () => ({ ipcApi: { request } }))
const i18n = createInstance()
await i18n.init({
  lng: 'en-US',
  resources: { 'en-US': { translation: en } },
  keySeparator: false,
  interpolation: { escapeValue: false }
})
const topic = { id: 'topic', activeNodeId: 'm6' } as Topic

function Harness({ currentTopic = topic, disabled = false }: { currentTopic?: Topic; disabled?: boolean }) {
  const compact = useManualChatCompaction({ topic: currentTopic, modelId: createUniqueModelId('p', 'm'), disabled })
  return (
    <>
      <button type="button" onClick={() => compact.tool.onSelect({})} disabled={compact.tool.disabled === true}>
        Open compact
      </button>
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
