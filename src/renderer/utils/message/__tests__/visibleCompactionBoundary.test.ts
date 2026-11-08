import { describe, expect, it } from 'vitest'

import type { CherryUIMessage } from '@shared/data/types/message'

import { projectVisibleCompactionBoundary } from '../visibleCompactionBoundary'

const row = (id: string, summary?: string, active = true): CherryUIMessage => ({
  id,
  role: 'assistant',
  parts: [{ type: 'text', text: id }],
  metadata: { status: 'success', isActiveBranch: active, compactionSummary: summary }
})

describe('visible compaction boundary', () => {
  it('shows only the deepest current-branch summary, not older or sibling summaries', () => {
    const messages = [row('old', 'old summary'), row('new', 'new summary'), row('sibling', 'wrong', false), row('tail')]
    const visible = projectVisibleCompactionBoundary(messages)
    expect(visible.boundary).toEqual({ afterMessageId: 'new', summary: 'new summary' })
    expect(messages[0].metadata?.compactionSummary).toBe('old summary')
    expect(visible.messages.at(-1)).toBe(messages.at(-1))
  })

  it('removes a stale boundary when a new context starts or markers are restored', () => {
    const clear: CherryUIMessage = { id: 'clear', role: 'user', parts: [{ type: 'data-clear', data: {} }] }
    expect(projectVisibleCompactionBoundary([row('old', 'summary'), clear, row('new')]).boundary).toBeUndefined()
    expect(projectVisibleCompactionBoundary([row('old'), row('new')]).boundary).toBeUndefined()
  })

  it('keeps the boundary visible when its persisted row is hidden without exposing that row', () => {
    const hidden: CherryUIMessage = {
      ...row('hidden', 'summary'),
      role: 'user',
      metadata: {
        ...row('hidden', 'summary').metadata,
        hiddenInChat: true
      }
    }
    const visible = projectVisibleCompactionBoundary([row('shown'), hidden, row('tail')])
    expect(visible.messages.map((m) => m.id)).toEqual(['shown', 'tail'])
    expect(visible.boundary).toEqual({ afterMessageId: 'shown', summary: 'summary' })
  })

  it.each([false, true])(
    'places a wholly hidden prefix before retained history, with clear-context=%s',
    (withClear) => {
      const hidden: CherryUIMessage = {
        ...row('hidden', 'summary'),
        role: 'user',
        metadata: {
          ...row('hidden', 'summary').metadata,
          hiddenInChat: true
        }
      }
      const clear: CherryUIMessage = { id: 'clear', role: 'user', parts: [{ type: 'data-clear', data: {} }] }
      const result = projectVisibleCompactionBoundary([
        ...(withClear ? [row('old'), clear] : []),
        hidden,
        row('retained')
      ])
      expect(result.messages.map((m) => m.id)).toEqual(withClear ? ['old', 'clear', 'retained'] : ['retained'])
      expect(result.boundary).toEqual({ afterMessageId: withClear ? 'clear' : undefined, summary: 'summary' })
    }
  )
})
