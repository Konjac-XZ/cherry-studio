import { type ReactNode, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { ReorderableList, ScrollArea, Sortable } from '@cherrystudio/ui'
import { providerListClasses } from '@renderer/pages/settings/ProviderSettings/primitives/ProviderSettingsPrimitives'
import type { Provider } from '@shared/data/types/provider'

import { getSortableProviderEntries, groupProvidersByPreset, reorderProviderBlocks } from './providerGrouping'
import ProviderListGroup from './ProviderListGroup'

export type ProviderListContentItemState = {
  dragging: boolean
}

interface ProviderListContentProps {
  providers: Provider[]
  visibleProviders: Provider[]
  hiddenBuiltInIds?: readonly string[]
  selectedProviderId?: string
  searchActive: boolean
  expandedGroups: Record<string, boolean>
  onToggleGroup: (presetProviderId: string) => void
  onAddAnotherInGroup?: (template: Provider) => void
  scrollerRef?: (element: HTMLDivElement | null) => void
  onDragStateChange: (nextDragging: boolean) => void
  onReorder: (reorderedProviders: Provider[]) => void | Promise<void>
  onReorderError?: (error: unknown) => void
  onHideProvider?: (provider: Provider) => void
  renderItem: (provider: Provider, index: number, state: ProviderListContentItemState) => ReactNode
}

export default function ProviderListContent({
  providers,
  visibleProviders,
  hiddenBuiltInIds = [],
  selectedProviderId,
  searchActive,
  expandedGroups,
  onToggleGroup,
  onAddAnotherInGroup,
  scrollerRef,
  onDragStateChange,
  onReorder,
  onReorderError,
  onHideProvider,
  renderItem
}: ProviderListContentProps) {
  const { t } = useTranslation()
  const entries = useMemo(() => groupProvidersByPreset(visibleProviders), [visibleProviders])
  const hasResults = visibleProviders.length > 0
  const visibleIndexById = useMemo(
    () => new Map(visibleProviders.map((provider, index) => [provider.id, index])),
    [visibleProviders]
  )

  const renderFlat = () => (
    <ReorderableList
      items={providers}
      visibleItems={visibleProviders}
      getId={(provider) => provider.id}
      onDragStateChange={onDragStateChange}
      onReorder={onReorder}
      onReorderError={onReorderError}
      className="w-full"
      gap="0.5rem"
      restrictions={{ scrollableAncestor: true }}
      renderItem={renderItem}
    />
  )

  // A visible group represents multiple provider rows in the persisted list,
  // so grouped sorting needs a provider-list adapter instead of ReorderableList.
  const renderGrouped = () => {
    const sortableItems = getSortableProviderEntries(entries, providers)

    const handleSortEnd = ({ oldIndex, newIndex }: { oldIndex: number; newIndex: number }) => {
      const nextProviders = reorderProviderBlocks({ providers, items: sortableItems, oldIndex, newIndex })

      if (nextProviders === providers) {
        return
      }

      try {
        void Promise.resolve(onReorder(nextProviders)).catch((error: unknown) => {
          onReorderError?.(error)
        })
      } catch (error: unknown) {
        onReorderError?.(error)
      }
    }

    const handleDragStart = () => {
      onDragStateChange(true)
    }

    const handleDragEnd = () => {
      onDragStateChange(false)
    }

    return (
      <Sortable
        items={sortableItems}
        itemKey={(item) => item.id}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragEnd}
        onSortEnd={handleSortEnd}
        collisionDetection="closest-center"
        className="w-full"
        gap="0.5rem"
        restrictions={{ scrollableAncestor: true }}
        renderItem={(item, state) => {
          if (item.kind === 'single') {
            return renderItem(item.provider, visibleIndexById.get(item.provider.id) ?? -1, state)
          }

          // In the drag overlay, render the group collapsed (header-only) so the
          // floating copy is a compact chip; the in-list placeholder still
          // renders expanded and reserves the full height.
          // Force-expand while searching: the user is actively looking for
          // matches and shouldn't have to click through a chevron to see them.
          const expanded = !state.overlay && (searchActive || (expandedGroups[item.presetProviderId] ?? false))
          const containsSelected = !!selectedProviderId && item.members.some((m) => m.id === selectedProviderId)
          const canonicalProvider = providers.find(
            (provider) => provider.id === item.presetProviderId && !hiddenBuiltInIds.includes(provider.id)
          )

          return (
            <ProviderListGroup
              presetProviderId={item.presetProviderId}
              members={item.members}
              items={providers}
              expanded={expanded}
              containsSelected={containsSelected}
              onToggle={() => onToggleGroup(item.presetProviderId)}
              onAddAnother={onAddAnotherInGroup}
              onDragStateChange={onDragStateChange}
              onReorder={onReorder}
              onReorderError={onReorderError}
              onHide={canonicalProvider && onHideProvider ? () => onHideProvider(canonicalProvider) : undefined}
              renderItem={renderItem}
            />
          )
        }}
      />
    )
  }

  const hasAnyGroup = entries.some((entry) => entry.kind === 'group')

  return (
    <ScrollArea
      className="min-h-0 flex-1"
      viewportProps={{ ref: scrollerRef, className: providerListClasses.scrollViewport }}>
      <div className={providerListClasses.sectionStack}>
        {hasResults ? (
          <section className={providerListClasses.section}>{hasAnyGroup ? renderGrouped() : renderFlat()}</section>
        ) : (
          <div className={providerListClasses.emptyState}>{t('common.no_results')}</div>
        )}
      </div>
    </ScrollArea>
  )
}
