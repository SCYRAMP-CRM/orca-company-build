import assert from 'node:assert/strict'
import { z } from 'zod'
import { BotSchema } from '../../../src/shared/bot-types'
import type { Agent } from './session.mjs'

const DebugPage = z.object({
  type: z.string(),
  url: z.string(),
  webSocketDebuggerUrl: z.string().optional()
})

/** Use the disposable desktop's regular owner IPC for the bot creation that a CLI cannot perform. */
export async function createFixtureBot(
  port: number,
  runtimeId: string,
  name: string,
  agent: Agent,
  importFrom?: { app: 'export'; path: string; name: string }
) {
  const pages = z.array(DebugPage).parse(
    await (
      await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(5_000)
      })
    ).json()
  )
  const page = pages.find(
    (candidate) =>
      candidate.type === 'page' &&
      candidate.url.startsWith('file:') &&
      candidate.webSocketDebuggerUrl
  )
  assert(page?.webSocketDebuggerUrl, 'No hidden Orca renderer found on the fixture debugging port')
  const endpoint = new URL(page.webSocketDebuggerUrl)
  assert.equal(endpoint.protocol, 'ws:')
  assert.equal(endpoint.hostname, '127.0.0.1')
  assert.equal(endpoint.port, String(port))
  const websocket = new WebSocket(endpoint)
  const response = await new Promise<unknown>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('The disposable owner IPC did not answer')),
      15_000
    )
    websocket.addEventListener(
      'error',
      () => {
        clearTimeout(timeout)
        reject(new Error('Could not connect to the hidden Orca renderer'))
      },
      { once: true }
    )
    websocket.addEventListener('message', ({ data }) => {
      const message = z
        .object({ id: z.number().optional(), result: z.unknown() })
        .parse(JSON.parse(String(data)))
      if (message.id === 1) {
        clearTimeout(timeout)
        resolve(message.result)
      }
    })
    websocket.addEventListener(
      'open',
      () => {
        websocket.send(
          JSON.stringify({
            id: 1,
            method: 'Runtime.evaluate',
            params: {
              awaitPromise: true,
              returnByValue: true,
              expression: `(async ({ runtimeId, name, agent, importFrom }) => {
            const ipc = window.api.runtime;
            const status = await ipc.call({ method: 'status.get', params: { probe: true } });
            if (!status.ok || status._meta.runtimeId !== runtimeId) {
              throw new Error('The renderer serves another Orca profile');
            }
            const created = await ipc.call({ method: 'bots.create', params: { name, agent, takingOver: true, ...(importFrom ? { importFrom } : {}) } });
            if (!created.ok) throw new Error(created.error.message);
            return created.result.bot;
          })(${JSON.stringify({ runtimeId, name, agent, importFrom })})`
            }
          })
        )
      },
      { once: true }
    )
  }).finally(() => websocket.close())

  const result = z
    .object({
      result: z.object({ value: z.unknown() }).optional(),
      exceptionDetails: z
        .object({
          exception: z.object({ description: z.string().optional() }).optional()
        })
        .optional()
    })
    .parse(response)
  assert(!result.exceptionDetails, result.exceptionDetails?.exception?.description)
  return BotSchema.parse(result.result?.value)
}
