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
