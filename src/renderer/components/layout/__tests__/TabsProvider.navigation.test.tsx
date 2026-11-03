// @vitest-environment jsdom
import { MockUseCacheUtils } from '@test-mocks/renderer/useCache'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSidebarActivationGateway } from '@renderer/components/app/sidebarShortcuts/runtime'
import { useTabsContext } from '@renderer/hooks/tab'
import type { Tab } from '@shared/data/cache/cacheValueTypes'

import { TabsProvider } from '../TabsProvider'

vi.mock('@renderer/components/AgentBrowserRuntimeHost', () => ({ AgentBrowserRuntimeHost: () => null }))

beforeEach(() => MockUseCacheUtils.resetMocks())
afterEach(cleanup)

function renderNavigation() {
  return renderHook(() => ({ tabs: useTabsContext(), gateway: useSidebarActivationGateway() }), {
    wrapper: ({ children }) => <TabsProvider>{children}</TabsProvider>
  })
}

describe('singleton page navigation', () => {
  // A pinned default page must not be recreated as an unpinned fallback on restart.
  it.each(['home', 'pinned-chat'])('restores a lone pinned Chat (%s) without duplicating the default page', (id) => {
    MockUseCacheUtils.setPersistCacheValue('ui.tab.pinned_tabs', [
      { id, type: 'route', url: '/app/chat?topicId=saved', title: 'Saved', isPinned: true }
    ])
    MockUseCacheUtils.setPersistCacheValue('ui.tab.normal_tabs', [])
    MockUseCacheUtils.setPersistCacheValue('ui.tab.active_tab_id', id)

    const { result } = renderNavigation()

    expect(result.current.tabs.tabs).toHaveLength(1)
    expect(result.current.tabs.activeTab).toMatchObject({
      id,
      url: '/app/chat?topicId=saved',
      isPinned: true,
      isDormant: false
    })
  })

  // Retargeting the current page to a different conversation must carry the destination through page dedupe.
  it('applies a sidebar destination to an existing pinned page while removing the repurposed source', () => {
    MockUseCacheUtils.setPersistCacheValue('ui.tab.pinned_tabs', [
      { id: 'chat', type: 'route', url: '/app/chat?topicId=old', title: 'Old', isPinned: true, metadata: { old: true } }
    ])
    MockUseCacheUtils.setPersistCacheValue('ui.tab.normal_tabs', [
      { id: 'notes', type: 'route', url: '/app/notes', title: 'Notes' }
    ])
    MockUseCacheUtils.setPersistCacheValue('ui.tab.active_tab_id', 'notes')
    const { result } = renderNavigation()

    act(() =>
      result.current.gateway.openWorkspace({
        url: '/app/chat?topicId=new#message',
        title: 'New topic',
        icon: 'emoji:🍒',
        conversation: { conversationType: 'assistant', conversationId: 'new' },
        metadata: {}
      })
    )

    expect(result.current.tabs.tabs).toHaveLength(1)
    expect(result.current.tabs.activeTab).toMatchObject({
      id: 'chat',
      url: '/app/chat?topicId=new#message',
      title: 'New topic',
      icon: 'emoji:🍒',
      isPinned: true,
      isDormant: false,
      metadata: {}
    })
  })

  // An Agent pin's presentation request is meaningful even when the singleton route URL does not change.
  it.each([false, true])('preserves Agent pin activation metadata when inNewTab is %s', (inNewTab) => {
    const work: Tab = {
      id: 'work',
      type: 'route',
      url: '/app/agents?agentId=agent-a',
      title: 'Work',
      isPinned: true,
      metadata: { retained: true }
    }
    MockUseCacheUtils.setPersistCacheValue('ui.tab.pinned_tabs', [
      work,
      { id: 'launcher', type: 'route', url: '/app/launchpad', title: 'Launchpad', isPinned: true }
    ])
    MockUseCacheUtils.setPersistCacheValue('ui.tab.normal_tabs', [])
    MockUseCacheUtils.setPersistCacheValue('ui.tab.active_tab_id', 'launcher')
    const { result } = renderNavigation()

    act(() =>
      result.current.gateway.openWorkspace(
        {
          url: work.url,
          title: 'Pinned Agent',
          icon: 'emoji:🤖',
          metadata: { agentPinPending: true },
          matchesTab: () => false
        },
        { inNewTab }
      )
    )

    expect(result.current.tabs.tabs.filter((tab) => tab.url.startsWith('/app/agents'))).toHaveLength(1)
    expect(result.current.tabs.activeTab).toMatchObject({
      id: 'work',
      title: 'Pinned Agent',
      icon: 'emoji:🤖',
      isPinned: true,
      metadata: { retained: true, agentPinPending: true }
    })
  })
})

describe('legacy reattachment and batched activation', () => {
  it.each([
    { name: 'cold default', incomingId: 'detached', pinned: false },
    { name: 'same ID', incomingId: 'home', pinned: false },
    { name: 'pinned page', incomingId: 'detached', pinned: true }
  ])('reattaches the incoming conversation onto the $name page', ({ incomingId, pinned }) => {
    if (pinned)
      MockUseCacheUtils.setPersistCacheValue('ui.tab.pinned_tabs', [
        { id: 'home', type: 'route', url: '/app/chat?topicId=old', title: 'Old', isPinned: true }
      ])
    const { result, rerender } = renderNavigation()
    act(() =>
      result.current.tabs.attachTab({
        id: incomingId,
        type: 'route',
        url: '/app/chat?topicId=returned#message',
        title: 'Returned topic',
        icon: 'emoji:🍒',
        metadata: { returned: true },
        isPinned: false
      })
    )

    expect(result.current.tabs.tabs).toHaveLength(1)
    rerender()
    expect(result.current.tabs.activeTab).toMatchObject({
      id: 'home',
      url: '/app/chat?topicId=returned#message',
      title: 'Returned topic',
      icon: 'emoji:🍒',
      metadata: { returned: true },
      isDormant: false
    })
    expect(Boolean(result.current.tabs.activeTab?.isPinned)).toBe(pinned)
  })

  it.each(['open', 'attach', 'activate'] as const)(
    'honors the last %s request when a batch returns to its original page',
    (entry) => {
      const { result } = renderNavigation()
      act(() => {
        const notesId = result.current.tabs.openTab('/app/notes', { id: 'notes' })
        if (entry === 'open') result.current.tabs.openTab('/app/chat?topicId=last#message')
        else if (entry === 'attach')
          result.current.tabs.attachTab({
            id: 'incoming',
            type: 'route',
            url: '/app/chat?topicId=last#message',
            title: 'Last'
          })
        else {
          result.current.tabs.setActiveTab(notesId)
          result.current.tabs.setActiveTab('home')
        }
      })
      expect(result.current.tabs.activeTabId).toBe('home')
      expect(result.current.tabs.activeTab?.isDormant).toBe(false)
      if (entry !== 'activate') expect(result.current.tabs.activeTab?.url).toBe('/app/chat?topicId=last#message')
      expect(result.current.tabs.tabs).toHaveLength(2)
    }
  )
})

it.each([true, false])(
  'keeps the current pin state (%s) when a legacy ID now belongs to a different page',
  (pinned) => {
    const current: Tab = {
      id: 'home',
      type: 'route',
      url: '/app/notes',
      title: 'Notes',
      isPinned: pinned,
      metadata: { oldPage: true }
    }
    MockUseCacheUtils.setPersistCacheValue(pinned ? 'ui.tab.pinned_tabs' : 'ui.tab.normal_tabs', [current])
    MockUseCacheUtils.setPersistCacheValue('ui.tab.active_tab_id', 'home')
    const { result, rerender } = renderNavigation()
    act(() =>
      result.current.tabs.attachTab({
        id: 'home',
        type: 'route',
        url: '/app/chat?topicId=returned#message',
        title: 'Returned',
        isPinned: !pinned,
        metadata: { returned: true }
      })
    )
    rerender()
    expect(result.current.tabs.tabs).toHaveLength(1)
    expect(result.current.tabs.activeTab).toMatchObject({
      id: 'home',
      url: '/app/chat?topicId=returned#message',
      title: 'Returned',
      isPinned: pinned,
      metadata: { returned: true }
    })
    expect(result.current.tabs.activeTab?.metadata).not.toHaveProperty('oldPage')
  }
)
