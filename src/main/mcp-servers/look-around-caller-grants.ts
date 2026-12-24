import { createHash, randomBytes } from 'node:crypto'

type LookAroundCaller = Readonly<{ sessionId: string; botId: string }>

const grants = new Map<string, { caller: LookAroundCaller; live: () => boolean }>()
const tokenKey = (token: string): string => createHash('sha256').update(token).digest('hex')

// A Look around grant cannot be exchanged for a regular CLI or bot caller.
export function issueLookAroundCaller(caller: LookAroundCaller, live: () => boolean) {
  const token = randomBytes(32).toString('base64url')
  const key = tokenKey(token)
  grants.set(key, { caller: Object.freeze({ ...caller }), live })
  return { token, revoke: () => grants.delete(key) }
}

export function lookAroundCaller(token: string, sessionId: string): LookAroundCaller | undefined {
  const grant = grants.get(tokenKey(token))
  return grant?.caller.sessionId === sessionId && grant.live() ? grant.caller : undefined
}
