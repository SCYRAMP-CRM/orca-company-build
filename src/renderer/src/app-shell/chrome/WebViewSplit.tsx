import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useWebViewWindow } from '@/lib/phone-layout/web-view-window'
import { useAppStore } from '@/store'

const openKey = 'orca.webView.split.open'
const ratioKey = 'orca.webView.split.percent'
function read(key: string) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}
function save(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    /* Session only. */
  }
}
function clamp(value: number) {
  return Math.max(25, Math.min(50, Math.round(value)))
}

export function useWebViewSplit(ready: boolean): boolean {
  const mode = useWebViewWindow()
  useLayoutEffect(() => {
    if (!mode) {
      return
    }
    const root = document.documentElement
    root.dataset.orcaWindow = mode
    return () => {
      delete root.dataset.orcaWindow
    }
  }, [mode])
  useLayoutEffect(() => {
    if (mode !== 'wide' || !ready) {
      return
    }
    const state = useAppStore.getState()
    state.setSidebarOpen(read(openKey) !== 'false')
    state.setRightSidebarOpen(false)
    return useAppStore.subscribe((next, previous) => {
      if (next.sidebarOpen !== previous.sidebarOpen) {
        save(openKey, String(next.sidebarOpen))
      }
    })
  }, [mode, ready])
  return mode === 'wide'
}

export function WebViewSplitDivider(): React.JSX.Element {
  const t = useTranslate()
  const [percent, setPercent] = useState(() => clamp(Number(read(ratioKey)) || 25))
  const drag = useRef<{ id: number; start: number; x: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--orca-list-width', `${percent}%`)
    return () => {
      root.style.removeProperty('--orca-list-width')
    }
  }, [percent])
  function change(value: number): void {
    const next = clamp(value)
    setPercent(next)
    save(ratioKey, String(next))
  }
  return (
    <div className="relative z-20 w-0 shrink-0">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={t('web.split.width', 'Chat list width')}
        aria-valuemin={25}
        aria-valuemax={50}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%`}
        tabIndex={0}
        data-web-view-divider=""
        className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 cursor-col-resize items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:ring-ring"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) {
            return
          }
          event.preventDefault()
          const parent = event.currentTarget.parentElement?.parentElement
          if (!parent) {
            return
          }
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = {
            id: event.pointerId,
            start: percent,
            x: event.clientX,
            width: parent.clientWidth
          }
        }}
        onPointerMove={(event) => {
          const held = drag.current
          if (held && event.pointerId === held.id) {
            setPercent(clamp(held.start + ((event.clientX - held.x) * 100) / held.width))
          }
        }}
        onPointerUp={(event) => {
          const held = drag.current
          if (held && event.pointerId === held.id) {
            drag.current = null
            change(held.start + ((event.clientX - held.x) * 100) / held.width)
          }
        }}
        onLostPointerCapture={() => {
          if (drag.current) {
            setPercent(drag.current.start)
          }
          drag.current = null
        }}
        onKeyDown={(event) => {
          const value = { ArrowLeft: percent - 1, ArrowRight: percent + 1, Home: 25, End: 50 }[
            event.key
          ]
          if (value !== undefined) {
            event.preventDefault()
            change(value)
          }
        }}
      >
        <span className="pointer-events-none h-10 w-1.5 rounded-full bg-muted-foreground" />
      </div>
    </div>
  )
}
