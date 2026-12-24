import { useTranslate } from '@/i18n/use-translate'
import { Input } from '@/components/ui/input'
import '../../assets/main.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, Monitor, RefreshCw, Keyboard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { initWebDeviceKeySupport } from '../runtime/security/web-device-key-support'
import { bindPreviewHost, message, type Preview } from './port-session'

type Host = ReturnType<typeof bindPreviewHost>
type Screen =
  | { kind: 'checking' }
  | { kind: 'error'; text: string }
  | { kind: 'list'; rows: Preview[] }
  | { kind: 'playing'; row: Preview }
function bridge(
  page: Window & { ReactNativeWebView?: { postMessage: (data: string) => void } } = window
) {
  return page.ReactNativeWebView
}

function post(state: 'list' | 'playing' | 'return') {
  bridge()?.postMessage(JSON.stringify({ t: 'orca-ports-v1', state }))
}

function Ports() {
  const t = useTranslate()
  const [screen, setScreen] = useState<Screen>({ kind: 'checking' })
  const [computer, setComputer] = useState('')
  const [keyboard, setKeyboard] = useState(false)
  const [round, setRound] = useState(0)
  const [choice, setChoice] = useState<Preview | null>(null)
  const image = useRef<HTMLImageElement>(null)
  const send = useRef<(value: object) => void>(() => {})
  const gesture = useRef<{ x: number; y: number; dragged: boolean } | null>(null)
  const host = useRef<Host | null>(null)
  const refresh = () => {
    setChoice(null)
    setRound((value) => value + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let objectUrl = ''
    let percent = 100
    let dispose = () => {}
    let firstFrame = true
    const timeout = setTimeout(() => fail('offline'), 25000)
    const cleanup = () => {
      clearTimeout(timeout)
      controller.abort()
      dispose()
      send.current = () => {}
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }
    function fail(reason: unknown) {
      if (signal.aborted) {
        return
      }
      cleanup()
      post('list')
      setScreen({ kind: 'error', text: message(reason) })
    }
    function resize() {
      send.current({
        type: 'viewport',
        width: Math.min(2048, Math.max(160, window.innerWidth)),
        height: Math.min(2048, Math.max(100, window.innerHeight)),
        percent
      })
    }
    function command(event: Event) {
      if (
        !(event instanceof MessageEvent) ||
        typeof event.data !== 'string' ||
        event.data.length > 256
      ) {
        return
      }
      if (event.data.startsWith('device ')) {
        setComputer(event.data.slice(7))
      }
      if (event.data === 'back') {
        if (choice && !signal.aborted && !firstFrame) {
          send.current({ type: 'back' })
        } else if (choice) {
          refresh()
        } else {
          post('return')
        }
      }
      if (/^scale (80|90|100|110|120|130|140)$/.test(event.data)) {
        percent = Number(event.data.slice(6))
        resize()
      }
    }
    function frame(blob: Blob) {
      if (signal.aborted || !choice) {
        return
      }
      const last = objectUrl
      objectUrl = URL.createObjectURL(blob)
      if (image.current) {
        image.current.src = objectUrl
      }
      if (last) {
        URL.revokeObjectURL(last)
      }
      if (firstFrame) {
        firstFrame = false
        clearTimeout(timeout)
        setScreen({ kind: 'playing', row: choice })
        post('playing')
        resize()
      }
    }
    setKeyboard(false)
    setScreen({ kind: 'checking' })
    document.addEventListener('message', command)
    window.addEventListener('resize', resize)
    window.addEventListener('pagehide', cleanup)
    post('list')
    async function begin() {
      await initWebDeviceKeySupport()
      if (signal.aborted) {
        return
      }
      if (!host.current) {
        host.current = bindPreviewHost(location.origin)
      }
      dispose = host.current.monitor(fail)
      if (choice) {
        const input = await host.current.open(choice, signal, frame, fail, () => {
          if (!signal.aborted) {
            post('return')
          }
        })
        if (signal.aborted) {
          return
        }
        send.current = input
        resize()
      } else {
        const rows = await host.current.list(signal)
        if (!signal.aborted) {
          clearTimeout(timeout)
          setScreen({ kind: 'list', rows })
        }
      }
    }
    void begin().catch((error: unknown) => fail(error instanceof Error ? error.message : 'offline'))
    return () => {
      document.removeEventListener('message', command)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pagehide', cleanup)
      cleanup()
    }
  }, [choice, round])

  return (
    <main className="fixed inset-0 bg-background text-foreground">
      <img
        alt={choice?.name ?? ''}
        ref={image}
        hidden={screen.kind !== 'playing'}
        className="absolute inset-0 h-full w-full touch-none select-none"
        draggable={false}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          gesture.current = { x: event.clientX, y: event.clientY, dragged: false }
        }}
        onPointerMove={(event) => {
          const start = gesture.current
          if (!start) {
            return
          }
          const dy = event.clientY - start.y
          if (!start.dragged && Math.hypot(event.clientX - start.x, dy) < 6) {
            return
          }
          start.dragged = true
          start.y = event.clientY
          send.current({
            type: 'scroll',
            x: start.x / innerWidth,
            y: Math.max(0, Math.min(1, start.y / innerHeight)),
            dy
          })
        }}
        onPointerCancel={() => {
          gesture.current = null
        }}
        onPointerUp={(event) => {
          if (gesture.current && !gesture.current.dragged) {
            send.current({
              type: 'tap',
              x: event.clientX / innerWidth,
              y: event.clientY / innerHeight
            })
          }
          gesture.current = null
        }}
      />
      {screen.kind === 'playing' ? (
        <div className="absolute bottom-2 left-2 flex gap-2">
          <Button
            size="icon"
            className="size-12"
            variant="secondary"
            aria-label={t('web.ports.keyboard', 'App keyboard')}
            onClick={() => setKeyboard((value) => !value)}
          >
            <Keyboard />
          </Button>
          {keyboard ? (
            <Input
              autoFocus
              aria-label={t('web.ports.field', 'Type into the focused field')}
              autoComplete="off"
              placeholder={t('web.ports.type', 'Type in app')}
              onInput={(event) => {
                if ('isComposing' in event.nativeEvent && event.nativeEvent.isComposing) {
                  return
                }
                send.current({ type: 'text', value: event.currentTarget.value })
                event.currentTarget.value = ''
              }}
              onKeyDown={(event) => {
                if (['Enter', 'Backspace'].includes(event.key)) {
                  send.current({ type: 'key', value: event.key })
                }
              }}
            />
          ) : null}
        </div>
      ) : (
        <section className="mx-auto h-full max-w-xl scrollbar-sleek overflow-y-auto p-5">
          <div className="mb-5 flex items-center justify-between">
            <h1 className="text-xl font-semibold">{t('web.ports.title', 'Ports')}</h1>
            <Button
              variant="ghost"
              className="min-h-12"
              disabled={screen.kind === 'checking'}
              onClick={refresh}
            >
              <RefreshCw />
              {t('web.ports.refresh', 'Refresh')}
            </Button>
          </div>
          <div className="mb-4 flex items-center gap-3 text-sm text-muted-foreground">
            <Monitor />
            <bdi>{computer || location.hostname}</bdi>
          </div>
          {screen.kind === 'list' && screen.rows.length ? (
            screen.rows.map((row) => (
              <Button
                key={row.key}
                variant="outline"
                className="mb-2 flex h-auto min-h-16 w-full justify-start text-left"
                onClick={() => setChoice(row)}
              >
                <span className="min-w-0 flex-1">
                  <bdi className="block truncate text-base">{row.title || row.name}</bdi>
                  <bdi className="block truncate text-sm text-muted-foreground">{row.name}</bdi>
                </span>
                <span className="font-mono text-sm">:{row.port}</span>
                <ArrowRight />
              </Button>
            ))
          ) : (
            <p role="status" className="my-6 text-base">
              {screen.kind === 'checking'
                ? t('web.ports.checking', 'Checking access and web previews...')
                : screen.kind === 'error'
                  ? screen.text
                  : t('web.ports.empty', 'No eligible web previews are running on this computer.')}
            </p>
          )}
          <Button
            variant="secondary"
            className="mt-4 min-h-12 w-full"
            onClick={() => post('return')}
          >
            {t('web.ports.return', 'Return to Orca')}
          </Button>
        </section>
      )}
    </main>
  )
}

if (window.top === window && location.protocol === 'https:' && bridge()) {
  createRoot(document.getElementById('root')!).render(<Ports />)
}
