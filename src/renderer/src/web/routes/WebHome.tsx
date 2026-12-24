import { useTranslate } from '@/i18n/use-translate'

export function WebHome(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex min-h-full items-center justify-center bg-background px-4 py-6 text-foreground">
      <div className="flex max-w-[420px] flex-col gap-1.5 text-center">
        <h1 className="text-xl font-semibold leading-7">{t('web.routes.homeTitle', 'Home')}</h1>
        <p className="text-sm text-muted-foreground">
          {t('web.routes.homeHint', 'Use Search below to open Orca.')}
        </p>
      </div>
    </div>
  )
}
