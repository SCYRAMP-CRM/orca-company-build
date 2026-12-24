import { AsyncLocalStorage } from 'node:async_hooks'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import {
  CALLER_IDENTITY_ENV,
  ORCA_AGENT_SESSION_TOOL_TOKEN_ENV,
  ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV,
  readInjectedAgentSessionId,
  readInjectedBotToken
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import type { RuntimeCallOptions } from '../../runtime/connection/types'
import { RuntimeClient } from '../../runtime/client'
import { PersistentLocalRuntimeTransport } from '../../runtime/connection/persistent-local-transport'
import { adoptSessionToolCaller } from '../../runtime/session-tool-caller'

export type ExpectedControlCaller = {
  principal: 'owner' | 'bot'
  sessionId: string | undefined
  terminalHandle: string | undefined
}

export function expectedControlCaller(env: NodeJS.ProcessEnv): ExpectedControlCaller | null {
  const principal = env[ORCA_CONTROL_EXPECTED_PRINCIPAL_ENV]
  const sessionId = readInjectedAgentSessionId(env)
  const terminalHandle = env.ORCA_TERMINAL_HANDLE?.trim() || undefined
  return (principal === 'owner' || principal === 'bot') && (sessionId || terminalHandle)
    ? { principal, sessionId, terminalHandle }
    : null
}

export class OrcaControlAdmission {
  private queued: Promise<void> = Promise.resolve()
  private readonly activeCall = new AsyncLocalStorage<{ live: boolean }>()

  constructor(
    private readonly token: string,
    private readonly expected: ExpectedControlCaller,
    private readonly env: NodeJS.ProcessEnv,
    private readonly trade: (token: string) => Promise<unknown>
  ) {}

  check(): Promise<void> {
    return this.run(async () => {})
  }

  run<TResult>(operation: () => Promise<TResult>): Promise<TResult> {
    const pending = this.queued.then(async () => {
      await this.refresh()
      const context = { live: true }
      return this.activeCall.run(context, async () => {
        try {
          return await operation()
        } finally {
          context.live = false
        }
      })
    })
    this.queued = pending.then(
      () => {},
      () => {}
    )
    return pending
  }

  inCurrentCall(): boolean {
    return this.activeCall.getStore()?.live === true
  }

  async runInternalStatus<TResult>(operation: () => Promise<TResult>): Promise<TResult> {
    if (!this.inCurrentCall()) {
      throw new Error('Orca Control internal status call has no admitted parent.')
    }
    await this.refresh()
    return operation()
  }

  private async refresh(): Promise<void> {
    this.env[ORCA_AGENT_SESSION_TOOL_TOKEN_ENV] = this.token
    try {
      await adoptSessionToolCaller(this.env, this.trade)
    } finally {
      delete this.env[ORCA_AGENT_SESSION_TOOL_TOKEN_ENV]
    }
    const actual = {
      principal: readInjectedBotToken(this.env) ? 'bot' : 'owner',
      sessionId: readInjectedAgentSessionId(this.env),
      terminalHandle: this.env.ORCA_TERMINAL_HANDLE?.trim() || undefined
    }
    if (
      actual.principal !== this.expected.principal ||
      actual.sessionId !== this.expected.sessionId ||
      actual.terminalHandle !== this.expected.terminalHandle
    ) {
      for (const key of CALLER_IDENTITY_ENV) {
        delete this.env[key]
      }
      throw new Error('Orca Control caller grant does not match this launch.')
    }
  }
}

export class AdmittedRuntimeClient extends RuntimeClient {
  constructor(private readonly admission: OrcaControlAdmission) {
    super(
      undefined,
      undefined,
      null,
      null,
      undefined,
      undefined,
      new PersistentLocalRuntimeTransport()
    )
  }

  override call<TResult>(method: string, params?: unknown, options?: RuntimeCallOptions) {
    if (this.admission.inCurrentCall()) {
      if (method !== 'status.get') {
        throw new Error('Orca Control refused an unexpected nested runtime call.')
      }
      return this.admission.runInternalStatus(() => super.call<TResult>(method, params, options))
    }
    return this.admission.run(() => super.call<TResult>(method, params, options))
  }
}

export function admittedStdioTransport(
  inner: Transport,
  admission: { check(): Promise<void> }
): Transport {
  const transport: Transport = {
    start: async () => {
      inner.onmessage = (message) => {
        if (
          'method' in message &&
          (message.method === 'tools/list' || message.method === 'tools/call')
        ) {
          void admission.check().then(
            () => transport.onmessage?.(message),
            async () => {
              if ('id' in message) {
                await inner.send({
                  jsonrpc: '2.0',
                  id: message.id,
                  error: { code: -32000, message: 'Orca Control caller authorization expired.' }
                } satisfies JSONRPCMessage)
              }
            }
          )
          return
        }
        transport.onmessage?.(message)
      }
      inner.onclose = () => transport.onclose?.()
      inner.onerror = (error) => transport.onerror?.(error)
      await inner.start()
    },
    send: (message) => inner.send(message),
    close: () => inner.close()
  }
  return transport
}
