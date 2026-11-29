import { GripVertical } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useGroupedSortableDragHandle } from '@renderer/components/VirtualList'

export default function ModelListDragHandle({ disabled }: { disabled?: boolean }) {
  const { t } = useTranslation()
  const ref = useGroupedSortableDragHandle()

  return (
    <button
      ref={ref}
      type="button"
      aria-label={t('richEditor.dragHandle')}
      disabled={disabled}
      className="flex size-6 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground disabled:cursor-default disabled:opacity-30"
      onClick={(event) => event.stopPropagation()}>
      <GripVertical aria-hidden className="size-3.5" />
    </button>
  )
}
