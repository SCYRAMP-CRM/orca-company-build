import { useLayoutEffect, useRef } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  SIDEBAR_BOTS_MIN_HEIGHT,
  SIDEBAR_PROJECTS_MIN_LIST_HEIGHT
} from '../../../../shared/sidebar-bots-height'

const key = 'orca.webView.botsFraction.v1'
function read(): number | null {
  try {
    const value = Number(localStorage.getItem(key))
    return value > 0 && value < 1 ? value : null
  } catch {
    return null
  }
}

// Measure the fixed siblings, never the panes whose heights this divider controls.
function fixedRows(parent: Element, ...panes: Element[]): Element[] {
  return Array.from(parent.children).flatMap((row): Element[] => {
    if (panes.includes(row)) {
      return []
    }
    return getComputedStyle(row).display === 'contents' ? fixedRows(row, ...panes) : [row]
  })
}

function floorControls(floors: HTMLElement): Element[] {
  const list = floors.querySelector(':scope > [data-sidebar-projects-list]')
  return list ? fixedRows(floors, list) : []
}

function rowHeight(row: Element): number {
  const style = getComputedStyle(row)
  if (style.display === 'none' || style.position === 'absolute' || style.position === 'fixed') {
    return 0
  }
  return (
    row.getBoundingClientRect().height +
    (Number.parseFloat(style.marginTop) || 0) +
    (Number.parseFloat(style.marginBottom) || 0)
  )
}

// The header and search controls can mount after the divider. Keep list rows out of both observers.
function observeLayout(
  parent: HTMLElement,
  bots: HTMLElement,
  floors: HTMLElement,
  handle: HTMLElement,
  fit: () => void
): () => void {
  const sizes = new ResizeObserver(fit)
  const mounts = new MutationObserver(watch)
  function watch() {
    sizes.disconnect()
    mounts.disconnect()
    sizes.observe(parent)
    sizes.observe(handle)
    mounts.observe(parent, { childList: true })
    mounts.observe(floors, { childList: true })
    for (const row of [...fixedRows(parent, bots, floors), ...floorControls(floors)]) {
      sizes.observe(row)
    }
    mounts.observe(bots, { childList: true })
    const body = bots.querySelector('[data-sidebar-section-header="bots"]')?.parentElement
    if (body) {
      mounts.observe(body, { childList: true })
      const list = body.querySelector('[data-bot-sidebar-list]')
      for (const child of body.children) {
        if (!child.contains(list)) {
          sizes.observe(child)
        }
      }
    }
    fit()
  }
  watch()
  return () => {
    sizes.disconnect()
    mounts.disconnect()
  }
}

/** Only the reserved strip takes touches. The two scroll views still own their entire row surfaces. */
export function WebViewBotsDivider({ first }: { first: boolean }): React.JSX.Element {
  const t = useTranslate()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const handle = ref.current
    const bots = handle?.parentElement
    const parent = bots?.parentElement
    const floors = parent?.querySelector<HTMLElement>(
      ':scope > [data-web-floor-region], :scope > [data-sidebar-projects-list]'
    )
    if (!handle || !bots || !parent || !floors) {
      return
    }
    const direction = first ? 1 : -1
    let preferred = read()
    let drag:
      | { id: number; y: number; height: number; requested: number; moved: boolean }
      | undefined
    const minimumBots = () => {
      const header = bots.querySelector<HTMLElement>('[data-sidebar-section-header="bots"]')
      const list = bots.querySelector<HTMLElement>('[data-bot-sidebar-list]')
      // The wrapped heading and any call controls must fit above the first scrollable row.
      const chrome =
        header && list
          ? Math.ceil(list.getBoundingClientRect().top - header.getBoundingClientRect().top)
          : (header?.offsetHeight ?? 0)
      return Math.max(
        SIDEBAR_BOTS_MIN_HEIGHT + handle.offsetHeight,
        chrome + handle.offsetHeight + 56,
        Number.parseFloat(getComputedStyle(bots).minHeight) || 0
      )
    }
    const initial = bots.offsetHeight
    let height = 0
    let minimum = 0
    let budget = 0
    let maximum = 0

    const render = (requested: number) => {
      const next = Math.max(minimum, Math.min(maximum, Math.round(requested)))
      if (height !== next) {
        height = next
        bots.style.setProperty('--orca-bots-height', `${height}px`)
        handle.setAttribute('aria-valuenow', String(height))
      }
    }
    const fit = () => {
      if (!parent.clientHeight || !handle.offsetHeight) {
        return
      }
      const reserved = fixedRows(parent, bots, floors).reduce((sum, row) => sum + rowHeight(row), 0)
      const available = Math.floor(parent.getBoundingClientRect().height - reserved)
      const controls = Math.ceil(
        floorControls(floors).reduce((sum, row) => sum + rowHeight(row), 0)
      )
      const normalMinimum = Math.ceil(minimumBots())
      const grip = handle.offsetHeight
      const short = available < normalMinimum + controls + SIDEBAR_PROJECTS_MIN_LIST_HEIGHT
      // Keep the saved ratio relative to the two lists. In short windows each pane also scrolls its header.
      budget = short ? available : available - controls
      const share = Math.max(0, Math.floor((budget - grip) / 3))
      minimum = short ? grip + share : normalMinimum
      maximum = Math.max(minimum, budget - (short ? share : SIDEBAR_PROJECTS_MIN_LIST_HEIGHT))
      handle.setAttribute('aria-valuemin', String(minimum))
      handle.setAttribute('aria-valuemax', String(maximum))
      const fallback = short ? (minimum + maximum) / 2 : initial
      render(drag?.requested ?? (preferred === null ? fallback : preferred * budget))
    }
    const commit = () => {
      if (budget <= height) {
        return
      }
      preferred = height / budget
      try {
        localStorage.setItem(key, String(preferred))
      } catch {
        /* Keep the session preference. */
      }
    }
    const finish = (save: boolean) => {
      const held = drag
      if (!held) {
        return
      }
      drag = undefined
      handle.removeAttribute('data-dragging')
      if (handle.hasPointerCapture(held.id)) {
        handle.releasePointerCapture(held.id)
      }
      if (save && held.moved && held.height !== height) {
        commit()
      } else {
        fit()
      }
    }
    const cancel = () => finish(false)
    const down = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || drag) {
        return
      }
      event.preventDefault()
      handle.setPointerCapture(event.pointerId)
      drag = { id: event.pointerId, y: event.clientY, height, requested: height, moved: false }
    }
    const move = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) {
        return
      }
      const delta = event.clientY - drag.y
      if (!drag.moved && Math.abs(delta) * (window.visualViewport?.scale || 1) < 4) {
        return
      }
      if (!drag.moved) {
        drag.moved = true
        handle.dataset.dragging = ''
      }
      drag.requested = drag.height + direction * delta
      render(drag.requested)
    }
    const up = (event: PointerEvent) => {
      if (event.pointerId !== drag?.id) {
        return
      }
      move(event)
      finish(true)
    }
    const extra = (event: PointerEvent) => {
      if (drag && event.pointerId !== drag.id) {
        cancel()
      }
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cancel()
      }
      if (drag || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) {
        return
      }
      event.preventDefault()
      render(height + direction * (event.key === 'ArrowDown' ? 8 : -8))
      commit()
    }
    const stopLayout = observeLayout(parent, bots, floors, handle, fit)
    handle.addEventListener('pointerdown', down)
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', cancel)
    handle.addEventListener('lostpointercapture', cancel)
    handle.addEventListener('keydown', keydown)
    window.addEventListener('pointerdown', extra, true)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', fit)
    return () => {
      stopLayout()
      cancel()
      bots.style.removeProperty('--orca-bots-height')
      handle.removeEventListener('pointerdown', down)
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', cancel)
      handle.removeEventListener('lostpointercapture', cancel)
      handle.removeEventListener('keydown', keydown)
      window.removeEventListener('pointerdown', extra, true)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', fit)
    }
  }, [first])
  return (
    <div
      ref={ref}
      role="separator"
      tabIndex={0}
      aria-orientation="horizontal"
      aria-label={t('sidebar.botsSplit.resize', 'Resize agents and floors')}
      data-sidebar-bots-resize-handle=""
      data-web-view-height={first ? 'below' : 'above'}
      className="absolute z-10 flex cursor-row-resize items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="pointer-events-none h-1 w-10 rounded-full bg-muted-foreground" />
    </div>
  )
}
