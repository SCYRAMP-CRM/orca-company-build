import React, {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  useState
} from 'react'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useAndroidWebView } from '@/lib/phone-layout/android-web-view'
import { usePhoneLayout } from '@/lib/phone-layout/phone-layout'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { onWebViewWindowChange } from '@/lib/phone-layout/web-view-window'
import { beginTouchOrder, type OrderLane } from './sidebar-touch-order'
import './sidebar-order.css'

type Row = { lane: OrderLane; from: number }
type OrderControls = {
  size: number
  rows: Map<string, Row>
  start: (event: React.PointerEvent<HTMLButtonElement>, row: Row, tap: () => void) => void
  move: (row: Row, to: number) => void
}
const OrderContext = createContext<OrderControls | null>(null)

export function useTouchOrderEnabled(): boolean {
  const embedded = useAndroidWebView()
  const phone = usePhoneLayout()
  return (phone || embedded !== null) && isWebClientLocation() && navigator.maxTouchPoints > 0
}

function gripSize() {
  const scale = window.visualViewport?.scale || 1
  return Math.min(104, Math.max(40, Math.ceil(40 / scale)))
}

// Register before the first contact. WebView may dispatch touchstart as passive otherwise.
function preventTouchClick(button: HTMLButtonElement | null) {
  if (!button) {
    return
  }
  const prevent = (event: TouchEvent) => {
    if (event.cancelable) {
      event.preventDefault()
    }
  }
  button.addEventListener('touchstart', prevent, { passive: false })
  return () => button.removeEventListener('touchstart', prevent)
}

export function SidebarOrder({
  lanes,
  revision,
  list,
  children
}: {
  lanes: OrderLane[]
  revision: string
  list: React.RefObject<HTMLDivElement | null>
  children: React.ReactNode
}) {
  const t = useTranslate()
  const size = useSyncExternalStore(onWebViewWindowChange, gripSize, () => 40)
  const cancel = useRef<(() => void) | null>(null)
  const pending = useRef(false)
  const [announcement, announce] = useState('')
  useLayoutEffect(() => () => cancel.current?.(), [revision])
  const controls = useMemo<OrderControls>(() => {
    const rows = new Map<string, Row>()
    for (const lane of lanes) {
      if (lane.keys.length > 1) {
        lane.keys.forEach((key, from) => rows.set(key, { lane, from }))
      }
    }
    function move({ lane, from }: Row, to: number) {
      if (pending.current || to === from || to < 0 || to >= lane.keys.length) {
        return
      }
      pending.current = true
      announce('')
      void lane
        .save(from, to)
        .then(() => {
          announce(
            t('sidebar.rowOrder.position', 'Moved to position {{position}} of {{count}}', {
              position: to + 1,
              count: lane.keys.length
            })
          )
        })
        .catch((error: unknown) => {
          toast.error(
            t(
              'sidebar.rowOrder.failed',
              'Could not save the order. Check the list before trying again.'
            ),
            {
              description: error instanceof Error ? error.message : undefined
            }
          )
        })
        .finally(() => {
          pending.current = false
        })
    }
    return {
      size,
      rows,
      move,
      start(event, row, tap) {
        event.stopPropagation()
        if (
          event.pointerType !== 'touch' ||
          event.button !== 0 ||
          !event.isPrimary ||
          pending.current ||
          !list.current
        ) {
          return
        }
        cancel.current?.()
        cancel.current = beginTouchOrder({
          ...row,
          list: list.current,
          grip: event.currentTarget,
          start: event.nativeEvent,
          move: (to) => move(row, to),
          tap
        })
      }
    }
  }, [lanes, list, size, t])
  return (
    <OrderContext.Provider value={controls}>
      {children}
      <span className="sr-only" role="status">
        {announcement}
      </span>
    </OrderContext.Provider>
  )
}

export function WithOrderGrip({
  rowKey,
  name,
  children
}: {
  rowKey: string
  name: string
  children: React.ReactNode
}) {
  const controls = useContext(OrderContext)
  const row = controls?.rows.get(rowKey)
  if (!row || !controls) {
    return <>{children}</>
  }
  return (
    <div data-sidebar-order-row={rowKey} className="relative flex min-w-0 items-start">
      <div className="@container/order min-w-0 flex-1">{children}</div>
      <OrderGrip name={name} controls={controls} row={row} />
    </div>
  )
}

function OrderGrip({ name, controls, row }: { name: string; controls: OrderControls; row: Row }) {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const label = t('sidebar.rowOrder.label', 'Reorder {{name}}', { name })
  const move = (step: number) => {
    setOpen(false)
    controls.move(row, row.from + step)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          ref={preventTouchClick}
          data-sidebar-order-grip=""
          style={{ width: controls.size, height: Math.max(44, controls.size) }}
          aria-label={label}
          aria-keyshortcuts="ArrowUp ArrowDown"
          title={t('sidebar.rowOrder.hint', 'Hold and drag or tap for move options')}
          variant="ghost-muted-inset"
          size="icon-lg"
          className="cursor-grab select-none"
          onPointerDown={(event) => controls.start(event, row, () => setOpen((value) => !value))}
          onContextMenu={(event) => {
            event.stopPropagation()
            event.preventDefault()
          }}
          onClick={(event) => {
            event.stopPropagation()
            if ('pointerType' in event.nativeEvent && event.nativeEvent.pointerType === 'touch') {
              event.preventDefault()
            }
          }}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              if (!event.repeat) {
                move(event.key === 'ArrowUp' ? -1 : 1)
              }
            }
          }}
        >
          <GripVertical
            style={{ width: controls.size * 0.4, height: controls.size * 0.4 }}
            aria-hidden
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        tone="menu"
        aria-label={label}
        className="w-auto"
        align="end"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <Button
          type="button"
          className="flex h-11 w-full justify-start"
          style={{ minHeight: controls.size }}
          variant="ghost"
          disabled={row.from === 0}
          onClick={() => move(-1)}
        >
          <ArrowUp aria-hidden />
          {t('sidebar.rowOrder.up', 'Move up')}
        </Button>
        <Button
          type="button"
          className="flex h-11 w-full justify-start"
          style={{ minHeight: controls.size }}
          variant="ghost"
          disabled={row.from === row.lane.keys.length - 1}
          onClick={() => move(1)}
        >
          <ArrowDown aria-hidden />
          {t('sidebar.rowOrder.down', 'Move down')}
        </Button>
      </PopoverContent>
    </Popover>
  )
}
