import { getDefaultRouteTitle } from '@renderer/utils/routeTitle'
import type { Tab } from '@shared/data/cache/cacheValueTypes'
import { isSameTabPage } from '@shared/utils/tabIdentity'

import type { OpenTabOptions } from './useTabsContext'

export function resolveTabOpen(
  tabs: readonly Tab[],
  url: string,
  options: OpenTabOptions
): { id: string; updates: Partial<Tab> } | undefined {
  const { type = 'route', id, title, icon, metadata } = options
  const samePage = tabs.find((tab) => isSameTabPage(tab, { type, url }))
  const existing = samePage ?? (id ? tabs.find((tab) => tab.id === id) : undefined)
  if (!existing) return undefined

  return {
    id: existing.id,
    updates: {
      url,
      ...((title !== undefined || !samePage) && { title: title ?? getDefaultRouteTitle(url) }),
      ...(('icon' in options || !samePage) && { icon }),
      metadata: samePage
        ? metadata === undefined
          ? existing.metadata
          : { ...existing.metadata, ...metadata }
        : metadata
    }
  }
}
