import { useTranslation } from 'react-i18next'

import { Tooltip } from '@cherrystudio/ui'
import { loggerService } from '@logger'
import ActionIconButton from '@renderer/components/ActionIconButton'
import CopyIcon from '@renderer/components/icons/CopyIcon'

import { useMessageListActions } from '../MessageListProvider'

const logger = loggerService.withContext('ThinkingBlock')

export function ThinkingBlockCopyAction({ content }: { content: string }) {
  const { copyText, notifyError } = useMessageListActions()
  const { t } = useTranslation()
  if (!copyText) return null

  const handleCopy = async () => {
    try {
      await copyText(content, { successMessage: t('common.copied') })
    } catch (error) {
      logger.error('Failed to copy thinking content', error as Error)
      notifyError?.(t('common.copy_failed'))
    }
  }

  return (
    <div className="absolute top-2 right-2 z-10">
      <Tooltip content={t('common.copy')} delay={800}>
        <ActionIconButton
          aria-label={t('common.copy')}
          className="size-6 rounded-md text-muted-foreground! hover:text-foreground!"
          icon={<CopyIcon size={15} />}
          onClick={() => void handleCopy()}
        />
      </Tooltip>
    </div>
  )
}
