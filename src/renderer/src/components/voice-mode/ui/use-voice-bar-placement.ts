import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const STORAGE_KEY = 'orca.voice-mode.panel-position.v1'
const EDGE = 8

type SavedPlacement = { x: number; y: number; width: number }
type Point = { left: number; top: number }
type Drag = {
  pointerId: number
  x: number
  y: number
  left: number
  top: number
  width: number
  height: number
}

function readSaved(): SavedPlacement | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (
      value &&
      typeof value === 'object' &&
      'x' in value &&
      typeof value.x === 'number' &&
      value.x >= 0 &&
      value.x <= 1 &&
      'y' in value &&
      typeof value.y === 'number' &&
      value.y >= 0 &&
      value.y <= 1 &&
      'width' in value &&
      typeof value.width === 'number' &&
      value.width >= 120 &&
      value.width <= 2000
    ) {
      return { x: value.x, y: value.y, width: value.width }
    }
  } catch {
    // Storage can be unavailable in a private or locked-down browser.
  }
  return null
}

function limits(
  width: number,
  height: number
): { left: number; top: number; width: number; height: number } {
  const innerWidth = Math.max(1, window.innerWidth)
  const innerHeight = Math.max(1, window.innerHeight)
  return {
    left: Math.max(EDGE, innerWidth - EDGE - width),
    top: Math.max(EDGE, innerHeight - EDGE - height),
    width: Math.max(1, innerWidth - EDGE * 2),
    height: Math.max(1, innerHeight - EDGE * 2)
  }
}

function clamp(value: number, maximum: number): number {
  return Math.min(Math.max(EDGE, value), maximum)
}

/** Keeps the floating panel in the viewport and remembers its last parked position. */
export function useVoiceBarPlacement() {
  const [saved] = useState(readSaved)
  const savedRef = useRef<SavedPlacement | null>(saved)
  const [floating, setFloating] = useState(saved !== null)
  const [width, setWidth] = useState(saved?.width ?? 440)
  const [point, setPoint] = useState<Point>({ left: EDGE, top: EDGE })
  const pointRef = useRef<Point>({ left: EDGE, top: EDGE })
  const panelRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<Drag | null>(null)
  const cleanupRef = useRef<(() => void) | null>(null)

  const moveTo = useCallback((next: Point) => {
    pointRef.current = { ...next }
    setPoint((previous) =>
      previous.left === next.left && previous.top === next.top ? previous : { ...next }
    )
  }, [])

  const keepInView = useCallback(() => {
    if (dragRef.current || !panelRef.current) {
      return
    }
    const rect = panelRef.current.getBoundingClientRect()
    const max = limits(rect.width, rect.height)
    const savedPosition = savedRef.current
    moveTo({
      left: clamp(
        savedPosition ? EDGE + savedPosition.x * (max.left - EDGE) : pointRef.current.left,
        max.left
      ),
      top: clamp(
        savedPosition ? EDGE + savedPosition.y * (max.top - EDGE) : pointRef.current.top,
        max.top
      )
    })
  }, [moveTo])

  useLayoutEffect(() => {
    if (floating) {
      keepInView()
    }
  }, [floating, keepInView, width])

  useEffect(() => {
    if (!floating || !panelRef.current) {
      return
    }
    const observer = new ResizeObserver(keepInView)
    observer.observe(panelRef.current)
    window.addEventListener('resize', keepInView)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', keepInView)
    }
  }, [floating, keepInView])

  useEffect(() => () => cleanupRef.current?.(), [])

  const park = useCallback((position: Point, panelWidth: number, panelHeight: number) => {
    const max = limits(panelWidth, panelHeight)
    const value = {
      x: max.left === EDGE ? 0 : (position.left - EDGE) / (max.left - EDGE),
      y: max.top === EDGE ? 0 : (position.top - EDGE) / (max.top - EDGE),
      width: panelWidth
    }
    savedRef.current = value
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
    } catch {
      // The panel stays movable for this session.
    }
  }, [])

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLButtonElement>) => {
      if (!event.isPrimary || event.button !== 0) {
        return
      }
      const panel = event.currentTarget.closest<HTMLElement>('[data-testid="voice-mode-pill"]')
      if (!panel) {
        return
      }
      event.preventDefault()
      const rect = panel.getBoundingClientRect()
      const panelWidth = Math.min(rect.width, Math.max(1, window.innerWidth - EDGE * 2))
      const panelHeight = Math.min(rect.height, Math.max(1, window.innerHeight - EDGE * 2))
      dragRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: rect.left,
        top: rect.top,
        width: panelWidth,
        height: panelHeight
      }
      setWidth(panelWidth)
      moveTo({ left: rect.left, top: rect.top })
      setFloating(true)
      const body = event.currentTarget.ownerDocument.body
      body.setPointerCapture(event.pointerId)
      const finish = (pointer: PointerEvent) => {
        const drag = dragRef.current
        if (!drag || pointer.pointerId !== drag.pointerId) {
          return
        }
        cleanupRef.current?.()
        cleanupRef.current = null
        dragRef.current = null
        if (body.hasPointerCapture(pointer.pointerId)) {
          body.releasePointerCapture(pointer.pointerId)
        }
        const measured = panelRef.current?.getBoundingClientRect()
        park(pointRef.current, measured?.width ?? drag.width, measured?.height ?? drag.height)
      }
      const move = (pointer: PointerEvent) => {
        const drag = dragRef.current
        if (!drag || pointer.pointerId !== drag.pointerId) {
          return
        }
        pointer.preventDefault()
        const max = limits(drag.width, drag.height)
        moveTo({
          left: clamp(drag.left + pointer.clientX - drag.x, max.left),
          top: clamp(drag.top + pointer.clientY - drag.y, max.top)
        })
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', finish)
      window.addEventListener('pointercancel', finish)
      cleanupRef.current = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', finish)
        window.removeEventListener('pointercancel', finish)
      }
    },
    [moveTo, park]
  )

  const dock = useCallback(() => {
    savedRef.current = null
    try {
      window.localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* Placement remains cleared in memory. */
    }
    setFloating(false)
  }, [])

  const onHandleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === 'Home' && floating) {
        event.preventDefault()
        dock()
        requestAnimationFrame(() =>
          document.querySelector<HTMLButtonElement>('[data-voice-bar-handle]')?.focus()
        )
        return
      }
      const step = event.shiftKey ? 1 : 20
      const offset = {
        ArrowLeft: { x: -step, y: 0 },
        ArrowRight: { x: step, y: 0 },
        ArrowUp: { x: 0, y: -step },
        ArrowDown: { x: 0, y: step }
      }[event.key]
      if (!offset) {
        return
      }
      const panel = event.currentTarget.closest<HTMLElement>('[data-testid="voice-mode-pill"]')
      if (!panel) {
        return
      }
      event.preventDefault()
      const rect = panel.getBoundingClientRect()
      const max = limits(rect.width, rect.height)
      const next = {
        left: clamp(rect.left + offset.x, max.left),
        top: clamp(rect.top + offset.y, max.top)
      }
      setWidth(rect.width)
      moveTo(next)
      setFloating(true)
      park(next, rect.width, rect.height)
      if (!floating) {
        requestAnimationFrame(() =>
          document.querySelector<HTMLButtonElement>('[data-voice-bar-handle]')?.focus()
        )
      }
    },
    [dock, floating, moveTo, park]
  )

  return {
    floating,
    panelRef,
    point,
    width,
    onPointerDown,
    onHandleKeyDown,
    dock
  }
}
