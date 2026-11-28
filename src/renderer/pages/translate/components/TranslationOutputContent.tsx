import type { ComponentProps } from 'react'

import { copySelectionAsSemanticHtml } from '@renderer/utils/selectionClipboard'

type Props = Pick<ComponentProps<'div'>, 'ref' | 'className' | 'children'> & {
  selectionCopy: 'text' | 'markdown' | 'native'
}

export function TranslationOutputContent({ ref, className, children, selectionCopy }: Props) {
  return (
    <div
      ref={ref}
      className={className}
      data-ui="translate.output-content"
      onCopy={
        selectionCopy === 'native' ? undefined : (event) => copySelectionAsSemanticHtml(event, selectionCopy === 'text')
      }>
      {children}
    </div>
  )
}
