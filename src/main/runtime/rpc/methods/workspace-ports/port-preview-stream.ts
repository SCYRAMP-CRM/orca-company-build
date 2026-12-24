import { randomUUID } from 'node:crypto'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import { z } from 'zod'
import {
  encodeBrowserScreencastFrame,
  BrowserScreencastOpcode
} from '../../../../../shared/browser/screencast/browser-screencast-protocol'
import { probeWorkspacePortPage } from '../../../../ports/workspace-port-page-probe'
import type { RpcContext } from '../../core'
import { findPortPreview, previewAccess, previewCaller } from './port-previews'

const control = lazyZodSchema(() => {
  const coordinate = z.number().min(0).max(1)
  return z.discriminatedUnion('type', [
    z.object({ type: z.literal('tap'), x: coordinate, y: coordinate }),
    z.object({
      type: z.literal('scroll'),
      x: coordinate,
      y: coordinate,
      dy: z.number().min(-2000).max(2000)
    }),
    z.object({
      type: z.literal('viewport'),
      width: z.int().min(160).max(2048),
      height: z.int().min(100).max(2048),
      percent: z.int().min(80).max(140)
    }),
    z.object({ type: z.literal('back') }),
    z.object({ type: z.literal('text'), value: z.string().max(256) }),
    z.object({ type: z.literal('key'), value: z.enum(['Enter', 'Backspace']) })
  ])
})
export function previewControl(bytes: Uint8Array) {
  if (bytes.length > 2048) {
    return null
  }
  try {
    return control.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data ?? null
  } catch {
    return null
  }
}

const active = new Set<string>()
export async function streamPortPreview(
  context: RpcContext,
  request: { key: string; runtimeId: string },
  emit: (event: unknown) => void
) {
  const {
    runtime,
    connectionId,
    signal,
    sendBinary,
    registerBinaryMessageHandler,
    pairedDeviceId
  } = context
  if (
    !previewCaller(context) ||
    !connectionId ||
    !pairedDeviceId ||
    !registerBinaryMessageHandler ||
    !sendBinary ||
    active.has(pairedDeviceId) ||
    active.size >= 8
  ) {
    emit({ type: 'unavailable', reason: 'denied' })
    return
  }
  active.add(pairedDeviceId)
  const id = randomUUID()
  let end = () => {}
  const done = new Promise<void>((resolve) => {
    end = resolve
  })
  let closed = false
  let remove = () => {}
  let dispose = () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  function close() {
    if (closed) {
      return
    }
    closed = true
    clearTimeout(timer)
    active.delete(pairedDeviceId!)
    remove()
    dispose()
    end()
  }
  function stop(reason: string) {
    if (!closed) {
      try {
        emit({ type: 'unavailable', reason })
      } finally {
        close()
      }
    }
  }
  runtime.registerSubscriptionCleanup(id, close, connectionId)
  signal?.addEventListener('abort', close, { once: true })
  try {
    if (signal?.aborted) {
      return
    }
    const lookup = () => findPortPreview(context, request.runtimeId, request.key)
    const row = await lookup()
    if (!row || closed || (await probeWorkspacePortPage(row)).kind !== 'page') {
      return stop('stopped')
    }
    const createPortGuest = runtime.getOffscreenBrowserBackend()?.createPortGuest
    if (!createPortGuest) {
      return stop('unsupported')
    }
    if (!(await previewAccess(context)) || closed) {
      return stop('denied')
    }
    const guest = createPortGuest(row.origin, () => stop('stopped'))
    dispose = guest.close
    const page = guest.page
    let width = 390,
      height = 800,
      seq = 0
    let validUntil = Date.now() + 12000
    const check = async () => {
      try {
        if (!(await previewAccess(context))) {
          return stop('denied')
        }
        if (!(await lookup())) {
          return stop('stopped')
        }
        if (!closed) {
          validUntil = Date.now() + 12000
          timer = setTimeout(() => void check(), 5000)
        }
      } catch {
        stop('offline')
      }
    }
    timer = setTimeout(() => void check(), 5000)
    page.on('paint', (_event, _dirty, image) => {
      if (closed || !seq) {
        return
      }
      if (Date.now() > validUntil) {
        return stop('offline')
      }
      const frame = encodeBrowserScreencastFrame({
        opcode: BrowserScreencastOpcode.Frame,
        seq: seq++,
        format: 'jpeg',
        metadata: { deviceWidth: width, deviceHeight: height },
        image: image.toJPEG(82)
      })
      if (sendBinary(frame, { dropWhenBacklogged: true }) === false) {
        close()
      }
    })
    remove = registerBinaryMessageHandler((bytes) => {
      if (closed || !seq) {
        return
      }
      if (Date.now() > validUntil) {
        return stop('offline')
      }
      const event = previewControl(bytes)
      if (!event) {
        return
      }
      if (event.type === 'viewport') {
        width = event.width
        height = event.height
        guest.resize(width, height, event.percent)
      } else if (event.type === 'back') {
        const index = page.navigationHistory.getActiveIndex()
        if (index > 0) {
          page.navigationHistory.goToIndex(index - 1)
        } else {
          emit({ type: 'return' })
        }
      } else if (event.type === 'text') {
        void page.insertText(event.value).catch(() => {})
      } else if (event.type === 'key') {
        page.sendInputEvent({ type: 'keyDown', keyCode: event.value })
        page.sendInputEvent({ type: 'keyUp', keyCode: event.value })
      } else {
        const x = Math.min(width - 1, Math.round(event.x * width)),
          y = Math.min(height - 1, Math.round(event.y * height))
        if (event.type === 'scroll') {
          page.sendInputEvent({ type: 'mouseWheel', x, y, deltaY: Math.round(event.dy), deltaX: 0 })
        } else {
          page.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
          page.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
        }
      }
    })
    await guest.start()
    if (closed) {
      return
    }
    emit({ type: 'ready', isolatedPreview: 1 })
    seq = 1
    page.invalidate()
    await done
  } catch {
    stop('stopped')
  } finally {
    signal?.removeEventListener('abort', close)
    runtime.cleanupSubscription(id)
    close()
  }
}
