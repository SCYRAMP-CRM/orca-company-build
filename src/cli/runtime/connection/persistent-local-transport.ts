import { randomUUID } from 'node:crypto'
import { createConnection, type Socket } from 'node:net'
import {
  findTransport,
  type RuntimeMetadata
} from '../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import type {
  ExpectedRuntimeSource,
  RuntimeOrchestrationEnvelope,
  RuntimeRpcResponse
} from '../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { MAX_LOCAL_RUNTIME_RPC_MESSAGE_BYTES } from '../../../shared/remote-runtime/rpc/local-runtime-rpc-limits'
import { daemonSocketDirIsTrusted } from '../../../main/daemon/endpoint/publication/daemon-socket-endpoint-path'
import { isSafeTimerDelayMs } from '../../../shared/concurrency/timer-delay'
import { persistentRequestLine, readPersistentFrame } from './persistent-local-frame'
import { runtimeAccessDeniedError } from './runtime-access-denied'
import { RuntimeClientError } from './types'

type Pending = {
  id: string
  written: boolean
  resolve: (response: RuntimeRpcResponse<unknown>) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

// The host reaps a silent socket at 30s and serves 32 at once: let go well before, so a call never
// races that reap and idle chats never hold the slots. Calls made in one burst share the socket.
const IDLE_CLOSE_MS = 5_000

/** MCP-only local connection. Ordinary CLI requests keep their existing one-call transport. */
export class PersistentLocalRuntimeTransport {
  private socket: Socket | null = null
  private endpoint: string | null = null
  private runtimeId: string | null = null
  private connecting: Promise<void> | null = null
  private pending: Pending | null = null
  private buffer = ''
  private sending = false
  private idleTimer: NodeJS.Timeout | null = null
  private idleSince = 0

  constructor(private readonly idleCloseMs = IDLE_CLOSE_MS) {}

  close(): void {
    this.clearIdle()
    const socket = this.socket
    this.socket = null
    socket?.destroy()
    this.connecting = null
    this.endpoint = null
    this.runtimeId = null
    this.buffer = ''
    this.failPending(
      new RuntimeClientError('runtime_unavailable', 'Orca closed the runtime connection.', {
        requestSent: this.pending?.written ?? false
      })
    )
  }

  async send<TResult>(
    metadata: RuntimeMetadata,
    method: string,
    params: unknown,
    timeoutMs: number,
    envelope?: RuntimeOrchestrationEnvelope,
    expectedRuntimeSource?: ExpectedRuntimeSource,
    onConnectError?: (code: unknown) => void
  ): Promise<RuntimeRpcResponse<TResult>> {
    if (this.sending) {
      throw new RuntimeClientError(
        'runtime_unavailable',
        'The admitted runtime client already has an active request.',
        { requestSent: false }
      )
    }
    this.sending = true
    try {
      return await this.sendOne<TResult>(
        metadata,
        method,
        params,
        timeoutMs,
        envelope,
        expectedRuntimeSource,
        onConnectError
      )
    } finally {
      this.sending = false
      this.startIdle()
    }
  }

  private async sendOne<TResult>(
    metadata: RuntimeMetadata,
    method: string,
    params: unknown,
    timeoutMs: number,
    envelope?: RuntimeOrchestrationEnvelope,
    expectedRuntimeSource?: ExpectedRuntimeSource,
    onConnectError?: (code: unknown) => void
  ): Promise<RuntimeRpcResponse<TResult>> {
    if (!isSafeTimerDelayMs(timeoutMs)) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Runtime request timeout is outside the supported range.',
        { requestSent: false }
      )
    }
    const transport = findTransport(metadata, 'unix', 'named-pipe')
    if (
      !transport ||
      (transport.kind === 'unix' && !daemonSocketDirIsTrusted(transport.endpoint))
    ) {
      throw new RuntimeClientError(
        'runtime_unavailable',
        'No trusted local Orca runtime endpoint is available.',
        { requestSent: false }
      )
    }
    // A suspended machine can delay the idle timer past the host's own reap.
    if (this.socket && Date.now() - this.idleSince >= this.idleCloseMs) {
      this.close()
    }
    this.clearIdle()
    if (this.endpoint !== transport.endpoint || this.runtimeId !== metadata.runtimeId) {
      this.close()
      this.endpoint = transport.endpoint
      this.runtimeId = metadata.runtimeId
    }
    if (!this.socket || this.socket.destroyed) {
      await this.connect(transport.endpoint, timeoutMs, onConnectError)
    }
    if (!this.socket || this.socket.destroyed) {
      throw new RuntimeClientError(
        'runtime_unavailable',
        'Orca closed the connection before dispatch.',
        { requestSent: false }
      )
    }
    const id = randomUUID()
    const serialized = persistentRequestLine(
      { id, authToken: metadata.authToken, method, params },
      envelope,
      expectedRuntimeSource
    )
    if (Buffer.byteLength(serialized, 'utf8') > MAX_LOCAL_RUNTIME_RPC_MESSAGE_BYTES) {
      throw new RuntimeClientError(
        'invalid_argument',
        `The serialized runtime request exceeds the ${MAX_LOCAL_RUNTIME_RPC_MESSAGE_BYTES}-byte local transport limit. Shorten the request before retrying.`,
        { effectsApplied: false, requestSent: false }
      )
    }
    const activeSocket = this.socket
    return new Promise<RuntimeRpcResponse<TResult>>((resolve, reject) => {
      const timer = setTimeout(() => {
        const written = this.pending?.written ?? false
        this.failPending(
          new RuntimeClientError(
            'runtime_timeout',
            'Timed out waiting for the Orca runtime to respond.',
            { requestSent: written }
          )
        )
        this.close()
      }, timeoutMs)
      this.pending = { id, written: false, resolve: resolve as Pending['resolve'], reject, timer }
      try {
        activeSocket.write(serialized)
        if (this.pending) {
          this.pending.written = true
        }
      } catch (error) {
        this.failPending(error instanceof Error ? error : new Error(String(error)))
        this.close()
      }
    })
  }

  private startIdle(): void {
    this.clearIdle()
    if (this.socket) {
      this.idleSince = Date.now()
      this.idleTimer = setTimeout(() => this.close(), this.idleCloseMs)
      this.idleTimer.unref()
    }
  }

  private clearIdle(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }

  private async connect(
    endpoint: string,
    timeoutMs: number,
    onConnectError?: (code: unknown) => void
  ): Promise<void> {
    if (this.connecting) {
      return this.connecting
    }
    const socket = createConnection(endpoint)
    this.socket = socket
    socket.setEncoding('utf8')
    socket.setNoDelay(true)
    socket.on('data', (chunk: string) => {
      if (this.socket === socket) {
        this.receive(chunk)
      }
    })
    socket.on('error', (error) => {
      if (this.socket !== socket) {
        return
      }
      this.failPending(
        runtimeAccessDeniedError(error) ??
          new RuntimeClientError(
            'runtime_unavailable',
            'This terminal could not connect to Orca.',
            { requestSent: this.pending?.written ?? false }
          )
      )
      socket.destroy()
    })
    socket.on('close', () => {
      if (this.socket !== socket) {
        return
      }
      this.socket = null
      this.buffer = ''
      this.failPending(
        new RuntimeClientError(
          'runtime_unavailable',
          'Orca closed the connection before responding.',
          { requestSent: this.pending?.written ?? false }
        )
      )
    })
    this.connecting = new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve)
      socket.once('error', reject)
    }).finally(() => {
      this.connecting = null
    })
    const giveUp = setTimeout(
      () => socket.destroy(new Error('Timed out connecting to Orca.')),
      timeoutMs
    )
    try {
      return await this.connecting
    } catch (error) {
      // The sender waits out a restart only for a connect that provably sent nothing.
      onConnectError?.(error instanceof Error && 'code' in error ? error.code : undefined)
      throw (
        runtimeAccessDeniedError(error as Error) ??
        new RuntimeClientError('runtime_unavailable', 'This terminal could not connect to Orca.', {
          requestSent: false
        })
      )
    } finally {
      clearTimeout(giveUp)
    }
  }

  private receive(chunk: string): void {
    this.buffer += chunk
    if (Buffer.byteLength(this.buffer, 'utf8') > MAX_LOCAL_RUNTIME_RPC_MESSAGE_BYTES) {
      this.failPending(
        new RuntimeClientError(
          'invalid_runtime_response',
          'The Orca runtime returned an oversized response frame.'
        )
      )
      this.close()
      return
    }
    let end = this.buffer.indexOf('\n')
    while (end !== -1) {
      const line = this.buffer.slice(0, end)
      this.buffer = this.buffer.slice(end + 1)
      const frame = readPersistentFrame(line, {
        id: this.pending?.id,
        runtimeId: this.runtimeId
      })
      if (frame.kind === 'refused') {
        this.failPending(new RuntimeClientError('invalid_runtime_response', frame.message))
        this.close()
        return
      }
      if (frame.kind === 'keepalive') {
        this.pending?.timer.refresh()
      } else if (this.pending) {
        const pending = this.pending
        this.pending = null
        clearTimeout(pending.timer)
        pending.resolve(frame.response)
      }
      end = this.buffer.indexOf('\n')
    }
  }

  private failPending(error: Error): void {
    const pending = this.pending
    this.pending = null
    if (pending) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
  }
}
