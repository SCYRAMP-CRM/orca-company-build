import { installWebViewScale } from '@/lib/phone-layout/web-view-scale'
import { useLayoutEffect } from 'react'
import { ContactRound, StickyNote, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

export function WebViewActions({
  onCrm,
  onNotes,
  back = false
}: {
  onCrm?: () => void
  /** Absent for a device that may not open the CRM notes. */
  onNotes?: () => void
  back?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  useLayoutEffect(installWebViewScale, [])
  const CrmIcon = back ? ArrowLeft : ContactRound
  return (
    <>
      {onCrm ? (
        <Button
          type="button"
          variant="web-nav"
          size="web-nav"
          onClick={onCrm}
          aria-label={back ? t('web.routes.crmBack', 'Back to Orca') : undefined}
          data-web-view-action="crm"
        >
          <CrmIcon aria-hidden />
          {back ? t('web.routes.back', 'Back') : t('web.routes.crm', 'CRM')}
        </Button>
      ) : null}
      {onNotes ? (
        <Button
          type="button"
          variant="web-nav"
          size="web-nav"
          onClick={onNotes}
          data-web-view-action="notes"
        >
          <StickyNote aria-hidden />
          {t('web.notes.title', 'Notes')}
        </Button>
      ) : null}
    </>
  )
}
