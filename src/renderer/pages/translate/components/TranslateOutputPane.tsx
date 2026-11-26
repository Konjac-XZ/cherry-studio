import { Check, Copy, Image, NotebookPen, Volume2 } from 'lucide-react'
import type { Ref } from 'react'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, ScrollArea } from '@cherrystudio/ui'
import { AppMarkdown } from '@renderer/components/markdown'
import { readTextAloud } from '@renderer/services/voice'
import { copySelectionAsSemanticHtml } from '@renderer/utils/selectionClipboard'

import IconButton from './IconButton'
import { useCopyTranslationImage } from './useCopyTranslationImage'

type Props = {
  ref?: Ref<HTMLDivElement>
  translatedContent: string
  enableMarkdown: boolean
  translating: boolean
  copied: boolean
  onCopy: () => void
  onExportToNotes: () => void
  onScroll: () => void
}

const TranslateOutputPane = ({
  ref,
  translatedContent,
  enableMarkdown,
  translating,
  copied,
  onCopy,
  onExportToNotes,
  onScroll
}: Props) => {
  const { t } = useTranslation()
  const { captureRef, copyingImage, copyImage } = useCopyTranslationImage(
    translatedContent,
    translating,
    enableMarkdown ? 'markdown' : 'text'
  )
  const readButtonRef = useRef<HTMLButtonElement>(null)
  const currentResultRef = useRef({ translatedContent, translating })
  currentResultRef.current = { translatedContent, translating }
  const playbackRef = useRef<AbortController | undefined>(undefined)
  useLayoutEffect(() => () => playbackRef.current?.abort(), [translatedContent, translating])
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  return (
    <div data-ui="translate.output" className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <ScrollArea
        viewportProps={{ ref: ref, onScroll: onScroll, className: 'overflow-x-hidden' }}
        className="selectable min-h-0 flex-1 text-base leading-relaxed">
        <div
          ref={captureRef}
          data-ui="translate.output-content"
          className="flex min-h-full flex-col p-4 pr-12 text-foreground"
          onCopy={(event) => copySelectionAsSemanticHtml(event, !enableMarkdown)}>
          {translating && !translatedContent ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <div className="h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground/30 border-t-muted-foreground" />
              <span>{t('translate.processing')}</span>
            </div>
          ) : translatedContent ? (
            enableMarkdown ? (
              <AppMarkdown isStreaming={translating}>{translatedContent}</AppMarkdown>
            ) : (
              <div className="wrap-break-word whitespace-pre-wrap text-foreground">{translatedContent}</div>
            )
          ) : null}
        </div>
      </ScrollArea>
      <div className="absolute top-4 right-3 flex">
        <IconButton size="sm" onClick={onCopy} disabled={!translatedContent} aria-label={t('common.copy')}>
          {copied ? <Check size={14} className="text-foreground" /> : <Copy size={14} />}
        </IconButton>
      </div>
      <div className="flex shrink-0 items-center px-3 py-4">
        {translatedContent && <span className="text-foreground-tertiary text-xs">{translatedContent.length}</span>}
        <Button
          ref={readButtonRef}
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('chat.message.read_aloud.label')}
          disabled={translating || !translatedContent.trim()}
          className="ml-auto text-muted-foreground"
          onClick={() => {
            playbackRef.current?.abort()
            const controller = new AbortController()
            playbackRef.current = controller
            void readTextAloud({
              text: translatedContent,
              mode: 'document',
              sourceLabel: 'document',
              sourceEntityId: 'translate-page-result',
              signal: controller.signal,
              isCurrent: () =>
                mountedRef.current &&
                !currentResultRef.current.translating &&
                currentResultRef.current.translatedContent === translatedContent,
              focusOnClose: () => readButtonRef.current?.focus()
            })
          }}>
          <Volume2 className="size-4" />
        </Button>
        <IconButton
          size="sm"
          onClick={() => void copyImage()}
          disabled={translating || !translatedContent.trim() || copyingImage}
          aria-label={t('preview.copy.image')}
          aria-busy={copyingImage}
          className="ml-1">
          <Image size={14} />
        </IconButton>
        <IconButton
          size="sm"
          onClick={onExportToNotes}
          disabled={!translatedContent.trim()}
          aria-label={t('notes.save')}
          className="ml-1">
          <NotebookPen size={14} />
        </IconButton>
      </div>
    </div>
  )
}

export default TranslateOutputPane
