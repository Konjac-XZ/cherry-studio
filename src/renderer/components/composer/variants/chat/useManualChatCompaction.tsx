import { RotateCcw, Shrink } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label
} from '@cherrystudio/ui'
import { loggerService } from '@logger'
import type { QuickPanelListItem } from '@renderer/components/QuickPanel'
import { ipcApi } from '@renderer/ipc'
import type { Topic } from '@renderer/types/topic'
import { formatErrorMessageWithPrefix } from '@renderer/utils/error'
import type { ManualChatCompactionRequest } from '@shared/ai/manualChatCompaction'
import type { UniqueModelId } from '@shared/data/types/model'

import type { ComposerToolbarCustomTool } from '../shared/ComposerToolbarShortcuts'

const TOOL_ID = 'composer:compact-context'
const logger = loggerService.withContext('manualChatCompaction')
const BLOCKED_KEYS = {
  busy: 'chat.compact.blocked.busy',
  paused: 'chat.compact.blocked.paused',
  unsupported: 'chat.compact.blocked.unsupported',
  'context-disabled': 'chat.compact.blocked.context-disabled',
  'message-window': 'chat.compact.blocked.message-window',
  changed: 'chat.compact.blocked.changed',
  'model-unavailable': 'chat.compact.blocked.model-unavailable'
} as const

export function useManualChatCompaction({
  topic,
  modelId,
  disabled,
  refresh
}: {
  topic?: Topic
  modelId?: UniqueModelId
  disabled: boolean
  refresh?: () => Promise<unknown>
}) {
  const { t } = useTranslation()
  const inputId = useId()
  const [target, setTarget] = useState<
    (Omit<ManualChatCompactionRequest, 'keepMessages' | 'modelId'> & { modelId?: UniqueModelId }) | null
  >(null)
  const [keep, setKeep] = useState('4')
  const [operation, setOperation] = useState<'compact' | 'restore' | null>(null)
  const pending = operation !== null
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null)
  const epoch = useRef(0)
  const inFlight = useRef(false)
  useEffect(() => {
    epoch.current += 1
    setTarget(null)
    setOperation(null)
    setFeedback(null)
    return () => {
      epoch.current += 1
    }
  }, [topic?.id])

  const open = useCallback(() => {
    if (disabled || pending || !topic?.activeNodeId) return
    setTarget({ topicId: topic.id, anchorMessageId: topic.activeNodeId, modelId })
    setFeedback(null)
  }, [disabled, modelId, pending, topic])
  const unavailable = disabled || pending || !topic?.activeNodeId
  const tool = useMemo<ComposerToolbarCustomTool>(
    () => ({
      id: TOOL_ID,
      label: t('chat.compact.title'),
      icon: <Shrink size={18} aria-hidden />,
      disabled: unavailable,
      requiresPanel: false,
      availableWithoutModel: true,
      onSelect: open
    }),
    [open, t, unavailable]
  )
  const item = useMemo<QuickPanelListItem>(
    () => ({
      id: TOOL_ID,
      label: t('chat.compact.title'),
      icon: <Shrink size={16} aria-hidden />,
      filterText: `${t('chat.compact.title')} compact`,
      disabled: unavailable,
      action: open
    }),
    [open, t, unavailable]
  )
  const keepCount = keep.trim() === '' ? NaN : Number(keep)
  const valid = Number.isSafeInteger(keepCount) && keepCount >= 0

  const submit = async (action: 'compact' | 'restore') => {
    if (!target || (action === 'compact' && (!valid || !target.modelId)) || disabled || inFlight.current) return
    const startedEpoch = epoch.current
    inFlight.current = true
    setOperation(action)
    setFeedback(null)
    try {
      const result =
        action === 'restore'
          ? await ipcApi.request('ai.chat.restore_context', {
              topicId: target.topicId,
              anchorMessageId: target.anchorMessageId
            })
          : await ipcApi.request('ai.chat.compact', { ...target, modelId: target.modelId!, keepMessages: keepCount })
      if (epoch.current !== startedEpoch) return
      if (result.status === 'done') {
        setFeedback({
          error: false,
          text:
            action === 'restore'
              ? t('chat.compact.restored')
              : t('chat.compact.done', { count: result.foldedMessages, kept: result.keptMessages })
        })
        // The durable write already succeeded; a failed refresh must not turn it into a failed compaction.
        if (refresh)
          void Promise.resolve()
            .then(refresh)
            .catch((error) => logger.warn('Failed to refresh compacted history', { error }))
      } else if (result.status === 'skipped') {
        setFeedback({
          error: false,
          text: t(action === 'restore' ? 'chat.compact.restore_empty' : 'chat.compact.skipped')
        })
      } else {
        setFeedback({ error: true, text: t(BLOCKED_KEYS[result.reason]) })
      }
    } catch (error) {
      if (epoch.current !== startedEpoch) return
      setFeedback({
        error: true,
        text: formatErrorMessageWithPrefix(
          error,
          t(action === 'restore' ? 'chat.compact.restore_failed' : 'chat.compact.failed')
        )
      })
    } finally {
      inFlight.current = false
      if (epoch.current === startedEpoch) setOperation(null)
    }
  }

  const dialog = (
    <Dialog
      open={target !== null}
      onOpenChange={(next) => {
        if (!next && !pending) setTarget(null)
      }}>
      <DialogContent closeLabel={t('common.close')} closeOnOverlayClick={false} showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{t('chat.compact.title')}</DialogTitle>
          <DialogDescription>{t('chat.compact.description')}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void submit('compact')
          }}>
          <div className="flex flex-col gap-2">
            <Label htmlFor={inputId}>{t('chat.compact.keep')}</Label>
            <Input
              id={inputId}
              type="number"
              min={0}
              step={1}
              value={keep}
              disabled={pending}
              aria-invalid={!valid}
              onChange={(event) => {
                setKeep(event.target.value)
                setFeedback(null)
              }}
            />
          </div>
          {pending ? (
            <p role="status">{t(operation === 'restore' ? 'chat.compact.restoring' : 'chat.compact.running')}</p>
          ) : null}
          {feedback ? (
            <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-error' : undefined}>
              {feedback.text}
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">{t('chat.compact.restore_hint')}</p>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              className="sm:mr-auto"
              disabled={pending || disabled}
              onClick={() => void submit('restore')}>
              <RotateCcw size={16} aria-hidden />
              {t('chat.compact.restore')}
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setTarget(null)}>
              {t('common.close')}
            </Button>
            <Button type="submit" disabled={pending || disabled || !valid || !target?.modelId}>
              {t('chat.compact.action')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
  return { tool, item, dialog, pending }
}
