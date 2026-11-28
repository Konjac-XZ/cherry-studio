import { Languages } from 'lucide-react'
import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { loggerService } from '@logger'
import type { ComposerSurfaceActions } from '@renderer/components/composer/ComposerSurface'
import { usePreference } from '@renderer/data/hooks/usePreference'
import { useLatest } from '@renderer/hooks/useLatest'
import { toast } from '@renderer/services/toast'
import { coordinateComposerInputTranslation, translateText } from '@renderer/utils/translate'

import type { ComposerToolbarCustomTool } from '../shared/ComposerToolbarShortcuts'

const logger = loggerService.withContext('ChatComposer')

export function useComposerInputTranslation({
  actionsRef,
  scopeKey,
  isActiveTab,
  hasText,
  onTextTranslated
}: {
  actionsRef: RefObject<Pick<ComposerSurfaceActions, 'getDraft' | 'replaceDraft' | 'focus'>>
  scopeKey: string
  isActiveTab: boolean
  hasText: boolean
  onTextTranslated: (text: string) => void
}) {
  const { t } = useTranslation()
  const [targetLanguage] = usePreference('chat.input.translate.target_language')
  const [isTranslating, setIsTranslating] = useState(false)
  const scopeKeyRef = useLatest(scopeKey)
  const isActiveTabRef = useLatest(isActiveTab)
  const controllerRef = useRef<AbortController | null>(null)

  const translate = useCallback(() => {
    const activeController = controllerRef.current
    if (activeController) {
      activeController.abort()
      return
    }

    const draft = actionsRef.current.getDraft()
    if (!draft.text.trim()) return

    const controller = new AbortController()
    controllerRef.current = controller
    setIsTranslating(true)

    const isCurrent = () => controllerRef.current === controller && scopeKeyRef.current === scopeKey

    void coordinateComposerInputTranslation({
      text: draft.text,
      targetLanguage,
      signal: controller.signal,
      translate: (sourceText, language, signal) => translateText(sourceText, language, undefined, signal),
      isCurrent,
      onTranslated: (translatedText) => {
        actionsRef.current.replaceDraft({ ...draft, text: translatedText })
        onTextTranslated(translatedText)
      },
      onError: (error) => {
        logger.warn('Failed to translate composer input', { error, scopeKey })
        toast.error(t('translate.error.failed'))
      },
      onSettledFocus: () => {
        if (!isActiveTabRef.current) return
        window.requestAnimationFrame(() => {
          if (scopeKeyRef.current === scopeKey && isActiveTabRef.current) {
            actionsRef.current.focus('end')
          }
        })
      }
    }).finally(() => {
      if (controllerRef.current !== controller) return
      controllerRef.current = null
      setIsTranslating(false)
    })
  }, [actionsRef, isActiveTabRef, onTextTranslated, scopeKey, scopeKeyRef, t, targetLanguage])

  useEffect(() => {
    return () => controllerRef.current?.abort()
  }, [scopeKey])

  const tool = useMemo<ComposerToolbarCustomTool>(
    () => ({
      id: 'composer:translate-input',
      label: isTranslating ? t('common.cancel') : t('translate.title'),
      icon: <Languages size={18} aria-hidden />,
      disabled: !isTranslating && !hasText,
      customizePlacement: 'leading',
      requiresPanel: false,
      availableWithoutModel: true,
      onSelect: translate
    }),
    [hasText, isTranslating, t, translate]
  )

  return { tool, isTranslating }
}
