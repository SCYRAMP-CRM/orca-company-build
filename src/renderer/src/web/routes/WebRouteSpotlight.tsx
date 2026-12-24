import { useLayoutEffect, useMemo, useState } from 'react'
import * as DialogPrimitive from 'radix-ui/dialog'
import {
  CheckIcon,
  CornerDownLeftIcon,
  SearchIcon,
  SearchXIcon,
  XIcon,
  CircleXIcon
} from 'lucide-react'
import { DialogOverlay } from '@/components/ui/dialog'
import { usePortalContainer } from '@/components/ui/portal-container-context'
import { OverlayFocusScope, useOverlayFocusScope } from '@/components/ui/use-overlay-focus-scope'
import { cn } from '@/lib/class-names'
import { handleImeOverlayEscape } from '@/lib/text-input/ime/ime-overlay-escape'
import { handleOverlayCloseAutoFocus } from '@/lib/overlay-interaction/overlay-focus-ownership'
import { useTranslate } from '@/i18n/use-translate'
import { filterWebRouteChoices, type WebSearchChoice } from './web-route-search-model'
import type { WebRoute } from './web-route'

const FIELD_ID = 'web-route-spotlight-field'
const LIST_ID = 'web-route-spotlight-list'
const optionId = (index: number): string => `web-route-spotlight-opt-${index}`

function Kbd({ className, ...props }: React.ComponentProps<'kbd'>): React.JSX.Element {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        'pointer-events-none inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] bg-muted px-1 font-mono text-[12px] leading-[1.5] text-muted-foreground select-none',
        className
      )}
      {...props}
    />
  )
}

function SpotlightBody({
  choices,
  current,
  onChoose
}: {
  choices: readonly WebSearchChoice[]
  current: WebRoute
  onChoose: (choice: WebSearchChoice) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const results = useMemo(() => filterWebRouteChoices(choices, query), [choices, query])
  const activeIndex = Math.min(active, Math.max(0, results.length - 1))
  const activeOption = results[activeIndex] ? optionId(activeIndex) : undefined

  useLayoutEffect(() => {
    if (activeOption) {
      document.getElementById(activeOption)?.scrollIntoView({ block: 'nearest' })
    }
  }, [activeOption, query])

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || event.target !== document.getElementById(FIELD_ID)) {
      return
    }
    const last = Math.max(0, results.length - 1)
    if (event.key === 'ArrowDown') {
      setActive(Math.min(activeIndex + 1, last))
    } else if (event.key === 'ArrowUp') {
      setActive(Math.max(activeIndex - 1, 0))
    } else if (event.key === 'PageDown') {
      setActive(Math.min(activeIndex + 6, last))
    } else if (event.key === 'PageUp') {
      setActive(Math.max(activeIndex - 6, 0))
    } else if (event.key === 'Enter') {
      if (results[activeIndex]) {
        onChoose(results[activeIndex])
      }
    } else {
      return
    }
    event.preventDefault()
  }

  return (
    <div data-slot="page-picker" onKeyDown={onKeyDown}>
      <div data-slot="page-picker-tools">
        <div data-slot="page-picker-field">
          <SearchIcon aria-hidden />
          <input
            id={FIELD_ID}
            type="text"
            role="combobox"
            aria-expanded
            aria-controls={LIST_ID}
            aria-activedescendant={activeOption}
            aria-label={t('web.routes.searchLabel', 'Search pages')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            placeholder={t('web.routes.searchPlaceholder', 'Search pages…')}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            className="min-w-0 flex-1 bg-transparent text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label={t('agentPicker.clearSearch', 'Clear search')}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                setActive(0)
                setQuery('')
                document.getElementById(FIELD_ID)?.focus({ preventScroll: true })
              }}
            >
              <CircleXIcon aria-hidden />
            </button>
          )}
        </div>
        <DialogPrimitive.Close aria-label={t('auto.components.ui.dialog.f26c4baeda', 'Close')}>
          <XIcon aria-hidden />
        </DialogPrimitive.Close>
      </div>
      <div
        id={LIST_ID}
        role="listbox"
        aria-label={t('web.routes.searchResults', 'Results')}
        aria-activedescendant={activeOption}
        className="min-h-0 overflow-y-auto scrollbar-sleek overscroll-contain outline-none"
      >
        {results.length === 0 ? (
          <p role="status" data-slot="page-picker-empty" className="text-muted-foreground">
            <SearchXIcon aria-hidden />
            {t('web.routes.searchEmpty', 'Nothing matches “{{query}}”.', { query: query.trim() })}
          </p>
        ) : (
          results.map((choice, index) => {
            const Icon = choice.icon
            const isCurrent = choice.route !== undefined && choice.route === current
            const selected = index === activeIndex
            return (
              <div key={choice.id} role="presentation">
                {!query.trim() && index === 0 ? (
                  <p
                    aria-hidden
                    data-slot="page-picker-label"
                    className="font-semibold text-muted-foreground uppercase"
                  >
                    {t('web.routes.searchGroup', 'Pages')}
                  </p>
                ) : null}
                <div
                  id={optionId(index)}
                  role="option"
                  aria-selected={selected}
                  aria-current={isCurrent ? 'page' : undefined}
                  data-current={isCurrent}
                  data-selected={selected}
                  onPointerMove={(event) => {
                    if (event.pointerType === 'mouse' && index !== activeIndex) {
                      setActive(index)
                    }
                  }}
                  onClick={() => onChoose(choice)}
                  className="jump-palette-item flex cursor-pointer items-center motion-safe:transition-colors"
                >
                  <Icon aria-hidden className="text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-foreground">{choice.label}</span>
                    <span data-slot="page-picker-hint" className="block text-muted-foreground">
                      <span className="sr-only">{t('web.routes.searchKind', 'Page')}, </span>
                      {choice.hint}
                    </span>
                  </span>
                  {isCurrent ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
                  {selected ? (
                    <CornerDownLeftIcon
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted-foreground pointer-coarse:hidden"
                    />
                  ) : null}
                </div>
              </div>
            )
          })
        )}
      </div>
      <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[13px] leading-[1.4] text-muted-foreground pointer-coarse:hidden">
        <span>
          <Kbd>↑↓</Kbd> {t('web.routes.searchMove', 'move')}
        </span>
        <span>
          <Kbd>↵</Kbd> {t('web.routes.searchOpen', 'open')}
        </span>
        <span className="ml-auto">
          <Kbd>{t('web.routes.escape', 'Esc')}</Kbd>{' '}
          {t('auto.components.ui.dialog.f26c4baeda', 'Close')}
        </span>
      </div>
      <p role="status" className="sr-only">
        {t('web.routes.searchCount', '{{count}} results', {
          count: results.length,
          defaultValue_one: '{{count}} result'
        })}
      </p>
    </div>
  )
}

export function WebRouteSpotlight({
  open,
  onOpenChange,
  choices,
  current,
  onChoose,
  restoreFocusTo
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  choices: readonly WebSearchChoice[]
  current: WebRoute
  onChoose: (choice: WebSearchChoice) => void
  restoreFocusTo: React.RefObject<HTMLElement | null>
}): React.JSX.Element {
  const t = useTranslate()
  const portalContainer = usePortalContainer()
  const { ref: focusScopeRef, scope } = useOverlayFocusScope()

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal container={portalContainer ?? undefined}>
        <DialogOverlay />
        <OverlayFocusScope value={scope}>
          <DialogPrimitive.Content
            ref={focusScopeRef}
            data-slot="web-route-spotlight"
            aria-describedby={undefined}
            className="fixed left-1/2 z-50 -translate-x-1/2 overflow-hidden rounded-xl border border-floating-border bg-popover text-popover-foreground shadow-floating outline-none motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in-0"
            onEscapeKeyDown={(event) => handleImeOverlayEscape(event)}
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              document.getElementById(FIELD_ID)?.focus({ preventScroll: true })
            }}
            onCloseAutoFocus={(event) =>
              handleOverlayCloseAutoFocus(event, (closeEvent) => {
                // Why: the dialog has no Radix trigger to hand focus back to.
                closeEvent.preventDefault()
                restoreFocusTo.current?.focus()
              })
            }
          >
            <DialogPrimitive.Title className="sr-only">
              {t('web.routes.search', 'Search')}
            </DialogPrimitive.Title>
            <SpotlightBody choices={choices} current={current} onChoose={onChoose} />
          </DialogPrimitive.Content>
        </OverlayFocusScope>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
