import { useState } from 'react'
import { Columns3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { LAYOUT_MAX_PANES, LAYOUT_MIN_PANES } from './layout-model'
import { useLayoutStore } from './layout-store'

const CHOICES = Array.from(
  { length: LAYOUT_MAX_PANES - LAYOUT_MIN_PANES + 1 },
  (_, offset) => LAYOUT_MIN_PANES + offset
)

/** The bottom-bar button, next to the page search, that splits the open chat view into 1 to 6 columns. */
export function LayoutButton(): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const count = useLayoutStore((state) => state.count)
  const changeCount = useLayoutStore((state) => state.changeCount)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="web-nav"
          size="web-nav"
          data-layout-button=""
          aria-label={t('components.layoutPage.buttonLabel', 'Layout')}
        >
          <Columns3 aria-hidden className="size-5" />
          <span className="hidden sm:inline">{t('components.layoutPage.title', 'Layout')}</span>
          {count > 1 ? <span className="text-xs text-muted-foreground">{count}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="w-64 space-y-2 p-3">
        <p className="text-sm font-medium">{t('components.layoutPage.columns', 'Columns')}</p>
        <p className="text-xs text-muted-foreground">
          {t(
            'components.layoutPage.hint',
            'Split this chat view. Each new column can show any chat of any workspace.'
          )}
        </p>
        <div
          role="group"
          className="flex gap-1"
          aria-label={t('components.layoutPage.columns', 'Columns')}
        >
          {CHOICES.map((choice) => (
            <button
              key={choice}
              type="button"
              data-layout-count={choice}
              aria-pressed={choice === count}
              onClick={() => {
                changeCount(choice)
                setOpen(false)
              }}
              className={
                choice === count
                  ? 'h-8 flex-1 rounded-md bg-accent text-sm font-semibold text-accent-foreground'
                  : 'h-8 flex-1 rounded-md text-sm text-muted-foreground hover:bg-accent/60'
              }
            >
              {choice}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
