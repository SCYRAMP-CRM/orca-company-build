import React, { createContext, useContext, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'

export type HeaderLayout = 'desktop' | 'full' | 'search' | 'more'
export const HeaderLayoutContext = createContext<HeaderLayout>('desktop')
export const HeaderToolsContext = createContext<{
  title: string
  accessory?: React.ReactNode
  preview?: React.ReactNode
}>({ title: '' })
export const InHeaderMenu = createContext(false)

export function useHeaderOverflow(): boolean {
  const layout = useContext(HeaderLayoutContext)
  return layout === 'more' || layout === 'search'
}

function moveFocus(event: React.KeyboardEvent<HTMLDivElement>): void {
  const { currentTarget, key, target } = event
  if (
    !(target instanceof HTMLElement) ||
    !currentTarget.contains(target) ||
    event.defaultPrevented
  ) {
    return
  }
  const items = Array.from(
    currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')
  )
  const index = items.indexOf(target)
  const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[key]
  if (next !== undefined && items.length) {
    event.preventDefault()
    event.stopPropagation()
    items[(next + items.length) % items.length].focus()
  }
}

/** The native options and add-project triggers keep their own pickers and focus return. */
export function SidebarHeaderMore({
  children,
  section,
  buttonRef
}: {
  children: React.ReactNode
  section: 'bots' | 'projects'
  buttonRef?: React.Ref<HTMLButtonElement>
}): React.JSX.Element {
  const t = useTranslate()
  const { title, accessory, preview } = useContext(HeaderToolsContext)
  const label = t('web.chatListView.moreActions', 'More actions for {{title}}', { title })
  const [open, setOpen] = useState(false)
  const menuRef = React.useRef<HTMLDivElement>(null)
  // Projects renders its collapse-all button via a list portal, outside this React event tree.
  React.useEffect(() => {
    const menu = menuRef.current
    if (!open || !menu || section !== 'projects') {
      return
    }
    const closeAfterCollapse = (event: MouseEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('[data-projects-collapse-toggle]')
      ) {
        setOpen(false)
      }
    }
    menu.addEventListener('click', closeAfterCollapse)
    return () => menu.removeEventListener('click', closeAfterCollapse)
  }, [open, section])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={buttonRef}
          type="button"
          variant="ghost-muted-inset"
          size="icon-xs"
          aria-label={label}
          aria-haspopup={preview ? 'dialog' : 'menu'}
          data-header-more={section}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              setOpen(true)
            }
          }}
        >
          <Ellipsis aria-hidden className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        tone="menu"
        role={preview ? 'dialog' : 'menu'}
        aria-label={label}
        data-header-menu={section}
        align="end"
        collisionPadding={8}
        ref={menuRef}
        onKeyDownCapture={moveFocus}
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.currentTarget.contains(event.target) &&
            event.target.closest(
              '[role="menuitem"]:not([aria-haspopup]), [data-bot-preview] button'
            )
          ) {
            setOpen(false)
          }
        }}
        onCloseAutoFocus={(event) => {
          if (document.activeElement?.closest('[data-bot-sidebar-search]')) {
            event.preventDefault()
          }
        }}
      >
        <InHeaderMenu value={true}>
          {preview ? (
            <div role="menu" aria-label={label}>
              {children}
            </div>
          ) : (
            children
          )}
          {accessory}
          {preview ? <div className="flex items-center py-2">{preview}</div> : null}
        </InHeaderMenu>
      </PopoverContent>
    </Popover>
  )
}
