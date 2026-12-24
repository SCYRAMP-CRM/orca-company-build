import { useTranslate } from '@/i18n/use-translate'

// Why: Company installers ship without any recorded Moving Parts notes.
export function EmptyMovingParts(): React.JSX.Element {
  const t = useTranslate()
  return (
    <p className="px-4 py-8 text-center text-sm text-muted-foreground">
      {t('web.features.noMovingParts', 'Nothing recorded yet.')}
    </p>
  )
}
