import { isProviderSettingsListVisibleProvider } from '@renderer/utils/providerSettings'
import { filterHiddenBuiltInProviders, filterRuntimeVisibleProviders } from '@renderer/utils/providerVisibility'
import type { RendererPersistCacheSchema } from '@shared/data/cache/cacheSchemas'
import type { Provider } from '@shared/data/types/provider'

import { matchKeywordsInProvider } from '../utils/providerDisplay'

/**
 * Sidebar filter modes. The list is flat (no enabled/disabled split), so the
 * filter is also the only knob for hiding disabled providers.
 *
 * - `enabled`: only `isEnabled === true`
 * - `disabled`: only `isEnabled === false`
 * - `all` (default): every provider
 * - `agent`: agent-entry hint; currently shares the `all` provider set because
 *   non-Anthropic chat models route through the local API gateway
 */
export type ProviderFilterMode = RendererPersistCacheSchema['settings.provider.filter_mode'] | 'hidden'

export function filterProviderList({
  providers,
  hiddenBuiltInIds,
  filterMode,
  isOvmsSupported,
  searchText,
  providerModelsIndex
}: {
  providers: readonly Provider[]
  hiddenBuiltInIds: readonly string[]
  filterMode: ProviderFilterMode
  isOvmsSupported: boolean | undefined
  searchText: string
  providerModelsIndex: ReadonlyMap<string, string> | null
}): Provider[] {
  const candidates =
    filterMode === 'hidden'
      ? filterHiddenBuiltInProviders(providers, hiddenBuiltInIds)
      : filterRuntimeVisibleProviders(providers, hiddenBuiltInIds)
  const keywords = searchText.toLowerCase().split(/\s+/).filter(Boolean)
  // Keep persisted manual order within every projected view.
  return candidates.filter((provider) => {
    if (!isProviderSettingsListVisibleProvider(provider)) return false
    if (provider.id === 'ovms' && !isOvmsSupported) return false
    if (filterMode === 'enabled' && !provider.isEnabled) return false
    if (filterMode === 'disabled' && provider.isEnabled) return false
    return matchKeywordsInProvider(keywords, provider, providerModelsIndex?.get(provider.id))
  })
}
