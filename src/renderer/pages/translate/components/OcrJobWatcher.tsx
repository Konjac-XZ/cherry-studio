import type { FC } from 'react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { loggerService } from '@logger'
import { useFileProcessingTask } from '@renderer/hooks/useFileProcessingTask'
import { toast } from '@renderer/services/toast'
import { formatErrorMessageWithPrefix } from '@renderer/utils/error'
import { FileProcessingTaskIdSchema } from '@shared/data/types/fileProcessing'

const logger = loggerService.withContext('TranslateOcrJobWatcher')

type Props = {
  jobId: string
  onCompleted: (text: string) => void
  onSettled: (jobId: string) => void
}

const OcrJobWatcher: FC<Props> = ({ jobId, onCompleted, onSettled }) => {
  const { t } = useTranslation()
  const { task, isSettled, isLoading, error } = useFileProcessingTask(FileProcessingTaskIdSchema.parse(jobId))
  const handledRef = useRef(false)

  useEffect(() => {
    if (handledRef.current) return

    const normalizeError = (error: unknown, fallbackMessage: string) => {
      if (error instanceof Error) return error
      if (typeof error === 'string' && error) return new Error(error)
      if (error && typeof error === 'object' && 'message' in error) {
        const message = (error as { message?: unknown }).message
        if (typeof message === 'string' && message) return new Error(message)
      }
      return new Error(fallbackMessage)
    }

    const rejectJob = (error: unknown, fallbackMessage: string) => {
      const normalizedError = normalizeError(error, fallbackMessage)
      toast.error(formatErrorMessageWithPrefix(normalizedError, t('translate.files.error.ocr')))
    }

    if (error || (!isLoading && !task)) {
      handledRef.current = true
      logger.error('Failed to observe OCR task.', error ?? new Error('Image OCR task became unobservable'), { jobId })
      rejectJob(error, 'Image OCR task became unobservable')
      onSettled(jobId)
      return
    }

    if (!isSettled || !task) return
    handledRef.current = true

    if (task.status === 'completed') {
      if (task.artifact.kind === 'text') {
        onCompleted(task.artifact.text)
        toast.success(t('translate.files.ocr_completed'))
      } else {
        const failure = new Error('Image OCR completed without a text artifact')
        logger.warn('Image OCR task completed without a text artifact.', { jobId })
        rejectJob(failure, failure.message)
      }
    } else {
      rejectJob(task.status === 'failed' || task.status === 'cancelled' ? task.error : undefined, 'Image OCR failed')
    }

    onSettled(jobId)
  }, [error, isSettled, isLoading, jobId, onCompleted, onSettled, task, t])

  return null
}

export default OcrJobWatcher
