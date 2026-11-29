import { Info, Shrink } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Tooltip
} from '@cherrystudio/ui'

export function MessageCompactionBoundary({
  summary,
  contextWindowLimit
}: {
  summary: string
  contextWindowLimit?: number
}) {
  const { t } = useTranslation()
  return (
    <div data-ui="chat.compaction.boundary" className="my-4 flex min-w-0 items-center gap-3 text-muted-foreground">
      <div aria-hidden className="min-w-3 flex-1 border-t border-dashed border-border" />
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <Shrink size={14} className="shrink-0" aria-hidden />
        <span>{t('chat.compact.boundary')}</span>
        {contextWindowLimit !== undefined && (
          <span>{t('chat.message.context_window_excluded', { limit: contextWindowLimit })}</span>
        )}
        <Dialog>
          <Tooltip content={t('chat.compact.view_summary')}>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t('chat.compact.view_summary')}>
                <Info size={16} aria-hidden />
              </Button>
            </DialogTrigger>
          </Tooltip>
          <DialogContent size="xl" className="flex max-h-[80vh] flex-col" closeLabel={t('common.close')}>
            <DialogHeader>
              <DialogTitle>{t('chat.compact.summary_title')}</DialogTitle>
              <DialogDescription>{t('chat.compact.summary_description')}</DialogDescription>
            </DialogHeader>
            <div
              tabIndex={0}
              role="region"
              aria-label={t('chat.compact.summary_title')}
              className="min-h-0 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words rounded-lg bg-background-subtle p-4 text-sm leading-relaxed select-text [overflow-wrap:anywhere]">
              {summary}
            </div>
          </DialogContent>
        </Dialog>
      </div>
      <div aria-hidden className="min-w-3 flex-1 border-t border-dashed border-border" />
    </div>
  )
}
