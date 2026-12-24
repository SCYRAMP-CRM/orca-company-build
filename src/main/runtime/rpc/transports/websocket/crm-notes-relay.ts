import type { IncomingMessage, ServerResponse } from 'node:http'
import { chatNamesCrmUrl } from '../../../../chat-names/chat-names-crm'
import {
  NOTES_RELAY_PREFIX,
  SESSION_COOKIE,
  CSRF_COOKIE,
  UPSTREAM_TIMEOUT_MS,
  MAX_IN_FLIGHT,
  ID,
  TOKEN,
  HEX64,
  route,
  reply,
  cookieValue,
  sameValue,
  noteWrite,
  pass,
  readJson,
  cookieAttributes,
  expiry,
  upstreamCookie,
  isText,
  AttemptLimiter,
  type Route,
  type CrmNotesRelayOptions,
  type CrmNotesRelay
} from './crm-notes-relay-parts'

export { NOTES_RELAY_PREFIX, crmNotesRelayConfigured } from './crm-notes-relay-parts'

/**
 * A small relay for the web app's Notes screen (the CRM's private notebook): only the routes of `route()`, always to the one
 * CRM address, an allow-list and not a proxy. It keeps nothing: the CRM token lives in an HttpOnly, SameSite=Strict cookie of
 * the person's own browser; nothing is stored or logged (no password, token or note text). Sign-in attempts are rate limited.
 * Off unless `<profile>/crm-notes-relay.json` says `{"enabled":true}`. The switch is checked every three seconds on use.
 */

export function createCrmNotesRelay(options: CrmNotesRelayOptions): CrmNotesRelay {
  const crmFetch = options.crmFetch ?? fetch
  const now = options.now ?? Date.now
  const crmOrigin = options.crmOrigin ?? chatNamesCrmUrl()
  const limiter = new AttemptLimiter(now)
  let inFlight = 0

  const upstream = (path: string, init: RequestInit): Promise<Response> =>
    crmFetch(new URL(crmOrigin + path), {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    })

  async function signIn(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await readJson(request)
    const username = body?.username
    const password = body?.password
    if (!isText(username, 256) || !username.trim() || !isText(password, 1024) || !password) {
      reply(response, 400, { error: 'bad-request' })
      return
    }
    // Why two keys: one for the whole relay (the tailnet front hides who is asking), one per account name.
    if (
      !limiter.allow('all', 20, 10 * 60_000) ||
      !limiter.allow('all-hour', 60, 60 * 60_000) ||
      !limiter.allow(`user:${username.trim().toLowerCase()}`, 5, 10 * 60_000)
    ) {
      reply(response, 429, { error: 'too-many-attempts' }, { 'Retry-After': '600' })
      return
    }
    let result: Response
    try {
      result = await upstream('/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: username.trim(), password })
      })
    } catch {
      reply(response, 503, { error: 'crm-unavailable' })
      return
    }
    void result.body?.cancel().catch(() => {})
    if (result.status === 429) {
      reply(response, 429, { error: 'crm-rate-limited' }, { 'Retry-After': '300' })
      return
    }
    if (!result.ok) {
      reply(response, result.status >= 500 ? 503 : 401, { error: 'sign-in-failed' })
      return
    }
    const token = upstreamCookie(result.headers.getSetCookie(), 'crm_token')
    if (!token || !TOKEN.test(token.value)) {
      reply(response, 503, { error: 'crm-unavailable' })
      return
    }
    const maxAge = expiry(token.value, token.header, now())
    if (maxAge <= 0) {
      reply(response, 503, { error: 'crm-unavailable' })
      return
    }
    reply(
      response,
      200,
      { ok: true },
      {
        'Set-Cookie': [
          `${SESSION_COOKIE}=${token.value}; ${cookieAttributes(request, maxAge)}`,
          `${CSRF_COOKIE}=; ${cookieAttributes(request, 0)}`
        ]
      }
    )
  }

  function signOut(request: IncomingMessage, response: ServerResponse): void {
    reply(
      response,
      200,
      { ok: true },
      {
        'Set-Cookie': [
          `${SESSION_COOKIE}=; ${cookieAttributes(request, 0)}`,
          `${CSRF_COOKIE}=; ${cookieAttributes(request, 0)}`
        ]
      }
    )
  }

  async function handleRoute(
    found: Route,
    request: IncomingMessage,
    response: ServerResponse,
    url: URL
  ): Promise<void> {
    if (found.kind === 'login') {
      await signIn(request, response)
      return
    }
    if (found.kind === 'logout') {
      signOut(request, response)
      return
    }
    const session = cookieValue(request.headers.cookie, SESSION_COOKIE)
    if (!session || !TOKEN.test(session)) {
      reply(response, 401, { error: 'signed-out' })
      return
    }
    const write = request.method !== 'GET'
    const csrfCookie = cookieValue(request.headers.cookie, CSRF_COOKIE)
    let body: Record<string, unknown> | null = null
    let target = ''
    let method = request.method ?? 'GET'
    const headers: Record<string, string> = { Accept: 'application/json' }

    if (found.kind === 'csrf') {
      const result = await upstream('/v1/auth/csrf-token', {
        headers: { ...headers, Cookie: `crm_token=${session}` }
      })
      if (!result.ok) {
        await pass(response, result)
        return
      }
      const parsed = (await result.json().catch(() => null)) as { csrfToken?: unknown } | null
      const issued = upstreamCookie(result.headers.getSetCookie(), 'crm_csrf')
      if (
        typeof parsed?.csrfToken !== 'string' ||
        !HEX64.test(parsed.csrfToken) ||
        issued?.value !== parsed.csrfToken
      ) {
        reply(response, 503, { error: 'crm-unavailable' })
        return
      }
      reply(
        response,
        200,
        { csrfToken: parsed.csrfToken },
        { 'Set-Cookie': `${CSRF_COOKIE}=${parsed.csrfToken}; ${cookieAttributes(request, 86_400)}` }
      )
      return
    }

    if (found.kind === 'me') {
      target = '/v1/auth/me'
    } else if (found.kind === 'list') {
      // Why exact keys: only the person's own notebook (entity type "user") is ever asked for.
      const keys = [...url.searchParams.keys()].sort().join(',')
      const entity = url.searchParams.get('entity_id') ?? ''
      if (
        keys !== 'entity_id,entity_type' ||
        url.searchParams.get('entity_type') !== 'user' ||
        !ID.test(entity)
      ) {
        reply(response, 400, { error: 'bad-request' })
        return
      }
      target = `/v1/org/notes?entity_type=user&entity_id=${encodeURIComponent(entity)}`
    } else {
      // Every write needs the double-submit token: the header must equal this browser's own cookie.
      const sent = request.headers['x-csrf-token']
      if (
        !write ||
        typeof sent !== 'string' ||
        !HEX64.test(sent) ||
        !csrfCookie ||
        !HEX64.test(csrfCookie) ||
        !sameValue(sent, csrfCookie)
      ) {
        reply(response, 403, { error: 'invalid-csrf' })
        return
      }
      headers['x-csrf-token'] = sent
      if (found.kind === 'remove') {
        target = `/v1/org/notes/${found.id}`
        method = 'DELETE'
      } else {
        const checked = noteWrite(found, await readJson(request))
        if (!checked) {
          reply(response, 400, { error: 'bad-request' })
          return
        }
        ;({ target, method, body } = checked)
        headers['Content-Type'] = 'application/json'
      }
    }

    headers.Cookie = `crm_token=${session}${write && csrfCookie ? `; crm_csrf=${csrfCookie}` : ''}`
    const result = await upstream(target, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {})
    })
    await pass(
      response,
      result,
      found.kind === 'me'
        ? (json) => ({ user: { id: (json as { user?: { id?: unknown } })?.user?.id ?? null } })
        : undefined
    )
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      if (!(await options.enabled())) {
        reply(response, 404, { error: 'notes-off' })
        return
      }
      let url: URL
      try {
        url = new URL(request.url ?? '', 'http://relay.invalid')
      } catch {
        reply(response, 400, { error: 'bad-request' })
        return
      }
      if (/%(?:25|2f|5c|00)/i.test(url.pathname) || url.pathname.includes('\\')) {
        reply(response, 404, { error: 'not-found' })
        return
      }
      const found = route(request.method ?? '', url.pathname)
      if (!found) {
        reply(response, request.method === 'OPTIONS' ? 405 : 404, { error: 'not-found' })
        return
      }
      // Same origin only: the page that asks is served by this very server.
      const site = request.headers['sec-fetch-site']
      const origin = request.headers.origin
      if (site === 'cross-site' || site === 'same-site') {
        reply(response, 403, { error: 'cross-site' })
        return
      }
      if (request.method !== 'GET') {
        let originHost = ''
        try {
          originHost = typeof origin === 'string' ? new URL(origin).host : ''
        } catch {
          originHost = ''
        }
        if (!originHost || originHost !== request.headers.host) {
          reply(response, 403, { error: 'cross-site' })
          return
        }
      }
      if (inFlight >= MAX_IN_FLIGHT) {
        reply(response, 429, { error: 'busy' }, { 'Retry-After': '5' })
        return
      }
      inFlight += 1
      try {
        await handleRoute(found, request, response, url)
      } finally {
        inFlight -= 1
      }
    } catch {
      // Never let a relay fault reach the Orca server; the message carries no request data.
      reply(response, 502, { error: 'crm-unavailable' })
    }
  }

  return {
    handles: (url) => (url ?? '').split('?', 1)[0].startsWith(NOTES_RELAY_PREFIX),
    handle
  }
}
