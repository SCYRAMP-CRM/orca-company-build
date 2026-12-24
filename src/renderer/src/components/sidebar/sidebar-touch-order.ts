export type OrderLane = {
  keys: string[]
  save: (from: number, to: number) => Promise<void>
}

type GripDrag = {
  grip: HTMLElement
  list: HTMLElement
  start: PointerEvent
  lane: OrderLane
  from: number
  move: (to: number) => void
  tap: () => void
}

function insertion(list: HTMLElement, x: number, y: number, lane: OrderLane, from: number) {
  const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-sidebar-order-row]')
  if (!hit || !list.contains(hit)) {
    return null
  }
  const index = lane.keys.indexOf(hit.dataset.sidebarOrderRow ?? '')
  if (index === -1) {
    return null
  }
  const box = hit.getBoundingClientRect()
  const after = y >= (box.top + box.bottom) / 2
  const slot = index + Number(after)
  const to = slot > from ? slot - 1 : slot
  return to === from ? null : { hit, to, edge: after ? 'after' : 'before' }
}

// Capture on the list once armed. A virtual row can unmount during edge scrolling.
export function beginTouchOrder({ grip, list, start, lane, from, move, tap }: GripDrag) {
  const { pointerId, clientX, clientY } = start
  const events = new AbortController()
  const capture = { capture: true, signal: events.signal }
  let x = clientX
  let y = clientY
  let armed = false
  let moved = false
  let frame = 0
  let marker: HTMLElement | undefined
  let previousTime = 0

  function target() {
    const bounds = list.getBoundingClientRect()
    if (!moved || x < bounds.left || x >= bounds.right || y < bounds.top || y >= bounds.bottom) {
      return null
    }
    return insertion(list, x, y, lane, from)
  }

  function paint(time: number) {
    const box = list.getBoundingClientRect()
    if (!list.isConnected || !box.height || !box.width || !list.hasPointerCapture(pointerId)) {
      cancel()
      return
    }
    if (moved && x >= box.left && x < box.right && y >= box.top && y < box.bottom) {
      const edge = Math.min(44, box.height / 4)
      const speed = Math.max(0, 1 - (box.bottom - y) / edge) - Math.max(0, 1 - (y - box.top) / edge)
      if (speed) {
        list.scrollTop += speed * Math.min(32, time - previousTime) * 0.55
      }
    }
    previousTime = time
    const drop = target()
    if (marker !== drop?.hit && marker) {
      delete marker.dataset.orderEdge
    }
    marker = drop?.hit
    if (drop && drop.hit.dataset.orderEdge !== drop.edge) {
      drop.hit.dataset.orderEdge = drop.edge
    }
    frame = requestAnimationFrame(paint)
  }

  const hold = window.setTimeout(() => {
    if (
      !grip.isConnected ||
      (!list.hasPointerCapture(pointerId) && !grip.hasPointerCapture(pointerId))
    ) {
      cancel()
      return
    }
    armed = true
    list.setPointerCapture(pointerId)
    grip.dataset.orderHeld = ''
    frame = requestAnimationFrame(paint)
  }, 350)

  function cancel() {
    if (events.signal.aborted) {
      return
    }
    clearTimeout(hold)
    cancelAnimationFrame(frame)
    events.abort()
    if (marker) {
      delete marker.dataset.orderEdge
    }
    delete grip.dataset.orderHeld
    if (grip.hasPointerCapture(pointerId)) {
      grip.releasePointerCapture(pointerId)
    }
    if (list.hasPointerCapture(pointerId)) {
      list.releasePointerCapture(pointerId)
    }
  }

  function track(event: PointerEvent) {
    if (event.pointerId !== pointerId) {
      return
    }
    x = event.clientX
    y = event.clientY
    if (!armed && Math.hypot(x - clientX, y - clientY) > 8) {
      cancel()
    }
    if (armed && Math.abs(y - clientY) >= 6) {
      moved = true
    }
  }

  window.addEventListener('pointermove', track, capture)
  window.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerId !== pointerId) {
        return
      }
      if (!(armed ? list : grip).hasPointerCapture(pointerId)) {
        cancel()
        return
      }
      x = event.clientX
      y = event.clientY
      const drop = armed ? target() : null
      cancel()
      if (drop) {
        move(drop.to)
      } else if (!armed && grip.isConnected) {
        tap()
      }
    },
    capture
  )
  window.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') {
        event.preventDefault()
        event.stopPropagation()
      }
      cancel()
    },
    capture
  )
  window.addEventListener(
    'touchstart',
    (event) => {
      if (event.touches.length > 1) {
        cancel()
      }
    },
    { ...capture, passive: true }
  )
  window.addEventListener(
    'lostpointercapture',
    (event) => {
      if (event.pointerId === pointerId && event.target === (armed ? list : grip)) {
        cancel()
      }
    },
    capture
  )
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    },
    capture
  )
  for (const name of [
    'pointercancel',
    'blur',
    'resize',
    'pagehide',
    'popstate',
    'orca-window-change'
  ]) {
    window.addEventListener(name, cancel, { signal: events.signal })
  }
  document.addEventListener('visibilitychange', cancel, capture)
  grip.setPointerCapture(pointerId)
  return cancel
}
