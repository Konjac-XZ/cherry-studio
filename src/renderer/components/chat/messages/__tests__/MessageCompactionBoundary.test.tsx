import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it, vi } from 'vitest'

vi.unmock('@cherrystudio/ui')

import { composeLocale } from '@renderer/i18n/composeLocale'
import customEnglish from '@renderer/i18n/custom-locales/en-us.json'
import english from '@renderer/i18n/locales/en-us.json'

import { MessageCompactionBoundary } from '../frame/MessageCompactionBoundary'

const i18n = createInstance()
await i18n.init({
  lng: 'en-US',
  resources: { 'en-US': { translation: composeLocale(english, customEnglish) } },
  keySeparator: false
})

describe('compaction boundary', () => {
  it('opens the exact summary as safe selectable text with keyboard access and returns focus on close', async () => {
    const user = userEvent.setup()
    const summary = '## Facts\nA long summary\n<script>alert(1)</script>'
    render(
      <I18nextProvider i18n={i18n}>
        <MessageCompactionBoundary summary={summary} contextWindowLimit={3} />
      </I18nextProvider>
    )
    expect(screen.getByText('Earlier context compacted')).toBeVisible()
    expect(screen.getByText(i18n.t('chat.message.context_window_excluded', { limit: 3 }))).toBeVisible()
    const trigger = screen.getByRole('button', { name: 'View summary' })
    await user.tab()
    expect(trigger).toHaveFocus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Context summary' })
    expect(within(dialog).getByRole('region', { name: 'Context summary' }).textContent).toBe(summary)
    expect(dialog.getElementsByTagName('script')).toHaveLength(0)
    await user.keyboard('{Escape}')
    expect(trigger).toHaveFocus()
  })
})
