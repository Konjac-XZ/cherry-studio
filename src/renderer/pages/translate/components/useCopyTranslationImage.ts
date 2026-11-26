import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { loggerService } from '@logger'
import { toast } from '@renderer/services/toast'

const logger = loggerService.withContext('TranslateOutputPane')

export function useCopyTranslationImage(
  translatedContent: string,
  translating: boolean,
  contentKind: 'text' | 'markdown' | 'json',
  fontSize?: number
) {
  const { t } = useTranslation()
  const captureRef = useRef<HTMLDivElement>(null)
  const imageCopyInFlight = useRef(false)
  const imageCopyRevision = useRef(0)
  const [copyingImage, setCopyingImage] = useState(false)
  const mountedRef = useRef(true)

  useLayoutEffect(() => {
    imageCopyRevision.current += 1
  }, [translatedContent, translating, contentKind, fontSize])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const copyImage = async () => {
    if (imageCopyInFlight.current || translating || !translatedContent.trim()) return
    imageCopyInFlight.current = true
    setCopyingImage(true)
    const revision = imageCopyRevision.current
    const isCurrent = () => mountedRef.current && imageCopyRevision.current === revision
    try {
      const [{ exportService }, { copyImageToClipboard }] = await Promise.all([
        import('@renderer/services/ExportService'),
        import('@renderer/utils/image')
      ])
      if (!isCurrent()) return
      // Flatten the translucent window surface onto an opaque themed export backdrop.
      const dataUrl = await exportService.captureScrollableAsDataUrl(captureRef, '--card')
      if (!isCurrent()) return
      if (!dataUrl) throw new Error('Translation image capture returned no image')
      await copyImageToClipboard(dataUrl)
      if (isCurrent()) toast.success(t('message.copied'))
    } catch (error) {
      if (isCurrent()) {
        logger.error('Failed to copy translation as image', error as Error)
        toast.error(t('common.copy_failed'))
      }
    } finally {
      imageCopyInFlight.current = false
      if (mountedRef.current) setCopyingImage(false)
    }
  }

  return { captureRef, copyingImage, copyImage }
}
