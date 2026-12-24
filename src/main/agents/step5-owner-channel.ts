import { createHash, randomUUID } from 'node:crypto'
import { watch } from 'node:fs'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'

const id = /^[a-zA-Z0-9_.:-]{1,128}$/
export const identity = lazyZodSchema(() =>
  z.strictObject({
    ownerLogin: z
      .string()
      .max(320)
      .regex(/^[a-z0-9_.+%-]+@[a-z0-9.-]+$/),
    ownerCrmUserId: z.string().regex(id),
    ownerOrganizationId: z.string().regex(id)
  })
)
const response = lazyZodSchema(() =>
  z.strictObject({
    ...identity.shape,
    host: z.string().regex(/^[a-z0-9.-]+:1678[79]$/i),
    expiresAt: z.number().int().positive()
  })
)

// Match both ends of the current loopback connection, not an address supplied
// by the browser. No bearer token, session cookie or persistent device key.
export function ticketOf(req: IncomingMessage, root: string) {
  const ticket = req.headers['x-orca-step5-ticket']
  if (ticket === undefined) {
    return undefined
  }
  const { socket, headers } = req
  const key = headers['sec-websocket-key']
  const local = (ip?: string) => ip === '127.0.0.1' || ip === '::ffff:127.0.0.1'
  if (
    typeof ticket !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(ticket) ||
    !key ||
    !headers.host ||
    headers.origin !== `https://${headers.host}` ||
    !local(socket.localAddress) ||
    !local(socket.remoteAddress) ||
    !socket.localPort ||
    !socket.remotePort
  ) {
    return null
  }
  const dir = join(root, ticket)
  const binding = createHash('sha256')
    .update(JSON.stringify([ticket, socket.remotePort, socket.localPort, headers.host, key]))
    .digest('hex')
  return async () => {
    if (socket.destroyed) {
      throw new Error('Closed socket')
    }
    const name = `${binding}.${randomUUID()}.ask`
    const request = join(dir, name)
    const result = `${request}.answer`
    const answer = Promise.withResolvers<void>()
    const observer = watch(dir, (_, file) => {
      if (file === `${name}.answer`) {
        answer.resolve()
      }
    })
    const lost = () => answer.reject(new Error('Owner verification unavailable'))
    observer.on('error', lost)
    socket.once('close', lost)
    const timeout = setTimeout(lost, 6000)
    try {
      await Promise.all([answer.promise, writeFile(request, '', { flag: 'wx', mode: 0o600 })])
      const data = response.parse(JSON.parse(await readFile(result, 'utf8')))
      if (socket.destroyed || data.host !== headers.host || data.expiresAt <= Date.now()) {
        throw new Error('Stale session')
      }
      const { ownerLogin, ownerCrmUserId, ownerOrganizationId, expiresAt } = data
      return { who: { ownerLogin, ownerCrmUserId, ownerOrganizationId }, expiresAt }
    } finally {
      clearTimeout(timeout)
      socket.off('close', lost)
      observer.close()
      await Promise.allSettled([unlink(request), unlink(result)])
    }
  }
}
