import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useAndroidWebView } from '@/lib/phone-layout/android-web-view'
import {
  chatTextSize,
  publishScale,
  resizeChat,
  saveScale,
  scaleCenter
} from '@/lib/phone-layout/web-view-scale'
import type { NativeChatTranscriptWindow } from './native-chat-transcript-window-types'

type ScrollOwner = Pick<NativeChatTranscriptWindow, 'restoreScrollOffset' | 'scrollToEnd'>

function point(list: TouchList) {
  const [a, b] = [list[0], list[1]]
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }
}

function readingPosition(scroller: HTMLElement) {
  const bounds = scroller.getBoundingClientRect()
  const { x, y } = scaleCenter() ?? {
    x: bounds.left + bounds.width / 2,
    y: bounds.top + bounds.height / 2
  }
  const range = document.caretRangeFromPoint?.(x, y)
  if (
    range &&
    scroller.contains(range.startContainer) &&
    range.startContainer.nodeType === Node.TEXT_NODE
  ) {
    const top = range.getBoundingClientRect().top
    return () =>
      scroller.contains(range.startContainer) ? range.getBoundingClientRect().top - top : 0
  }
  const row = [...scroller.querySelectorAll('[data-native-chat-row-key]')].find(
    (el) => el.getBoundingClientRect().bottom > y
  )
  const top = row?.getBoundingClientRect().top ?? 0
  return () => (row?.isConnected ? row.getBoundingClientRect().top - top : 0)
}

export function useWebViewPinch(
  transcript: RefObject<HTMLDivElement | null>,
  key: string,
  owner: ScrollOwner,
  following: () => boolean
): void {
  const embedded = useAndroidWebView()
  const latest = useRef({ owner, following })
  useLayoutEffect(() => {
    latest.current = { owner, following }
  })
  useLayoutEffect(() => {
    const scroll = transcript.current?.closest<HTMLElement>('[data-native-chat-scroll]')
    if (!embedded || !scroll) {
      return
    }
    publishScale()
    let pinch: { distance: number; size: number } | null = null
    let gestureAnchor: (() => number) | null = null
    let frame = 0
    let restore = 0
    let pending: ReturnType<typeof point> | null = null
    const anchor = () => {
      if (!scroll.clientHeight) {
        return
      }
      cancelAnimationFrame(restore)
      const tail = latest.current.following()
      const delta = gestureAnchor ?? readingPosition(scroll)
      if (pinch) {
        gestureAnchor = delta
      }
      const reconcile = () => {
        if (tail) {
          if (latest.current.following()) {
            latest.current.owner.scrollToEnd()
          }
        } else {
          const dy = delta()
          if (Math.abs(dy) > 0.5) {
            latest.current.owner.restoreScrollOffset(scroll.scrollTop + dy)
          }
        }
      }
      restore = requestAnimationFrame(() => {
        reconcile()
        restore = requestAnimationFrame(reconcile)
      })
    }
    function paint() {
      frame = 0
      if (pending && pinch) {
        resizeChat((pinch.size * pending.distance) / pinch.distance, pending)
      }
      pending = null
    }
    const finish = () => {
      cancelAnimationFrame(frame)
      if (pinch) {
        paint()
        saveScale()
      }
      pinch = null
      gestureAnchor = null
    }
    const start = (event: TouchEvent) => {
      cancelAnimationFrame(restore)
      if (event.touches.length !== 2) {
        finish()
        return
      }
      if (
        !event.cancelable ||
        !document.getSelection()?.isCollapsed ||
        Array.from(event.touches).some(
          ({ target }) =>
            !(target instanceof Element) ||
            !scroll.contains(target) ||
            target.closest(
              'pre, button, a, input, textarea, [contenteditable], img, video, canvas, iframe'
            )
        )
      ) {
        return
      }
      const { distance } = point(event.touches)
      if (distance < 12) {
        return
      }
      event.preventDefault()
      pinch = { distance, size: chatTextSize() }
    }
    const move = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2 || !event.cancelable) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      pending = point(event.touches)
      if (!frame) {
        frame = requestAnimationFrame(paint)
      }
    }
    scroll.addEventListener('touchstart', start, { passive: false })
    scroll.addEventListener('touchmove', move, { passive: false })
    scroll.addEventListener('touchend', finish)
    scroll.addEventListener('touchcancel', finish)
    window.addEventListener('blur', finish)
    window.addEventListener('orca-before-text-resize', anchor)
    return () => {
      scroll.removeEventListener('touchstart', start)
      scroll.removeEventListener('touchmove', move)
      scroll.removeEventListener('touchend', finish)
      scroll.removeEventListener('touchcancel', finish)
      window.removeEventListener('blur', finish)
      window.removeEventListener('orca-before-text-resize', anchor)
      cancelAnimationFrame(restore)
      cancelAnimationFrame(frame)
    }
  }, [embedded, transcript, key])
}
