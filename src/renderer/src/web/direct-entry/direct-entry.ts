import { PAIRING_INPUT_MAX_CHARACTERS } from '../../../../shared/remote-runtime/pairing/mobile-pairing-protocol-limits'
import { parseWebPairingInput, type WebPairingOffer } from '../pairing/web-pairing'

export const DIRECT_ENTRY_PATH = '/orca-connect'

const RESPONSE_MAX_CHARACTERS = 16 * 1024
const REQUEST_TIMEOUT_MS = 15_000
const DEFAULT_RETRY_SECONDS = 3
const MAX_RETRY_SECONDS = 30
const BASE64URL_CODE = /^[A-Za-z0-9_-]+={0,2}$/
const JSON_CONTENT_TYPE = /^application\/json\s*(;|$)/i

export type DirectEntryPage = Pick<Location, 'origin' | 'protocol' | 'host'>

export type DirectEntryOutcome =
  | { kind: 'offer'; offer: WebPairingOffer }
  /** 429 or 503: the host is busy and says when to ask again. */
  | { kind: 'busy'; retryAfterSeconds: number }
  /** Everything else (no endpoint, denied, bad answer, network error): the normal pairing card. */
  | { kind: 'unavailable' }

export function parseRetryAfterSeconds(header: string | null): number {
  if (!header || !/^\d{1,5}$/.test(header.trim())) {
    return DEFAULT_RETRY_SECONDS
  }
  return Math.min(Math.max(Number(header.trim()), 1), MAX_RETRY_SECONDS)
}

// Why: the code is a runtime credential, so only the one agreed shape (bare base64url v2, runtime
// scope, this page's own host over the page's own scheme) may become a stored pairing.
export function parseDirectEntryOffer(
  code: unknown,
  page: DirectEntryPage
): WebPairingOffer | null {
  if (
    typeof code !== 'string' ||
    code.length === 0 ||
    code.length > PAIRING_INPUT_MAX_CHARACTERS ||
    !BASE64URL_CODE.test(code)
  ) {
    return null
  }
  const offer = parseWebPairingInput(code)
  if (!offer || offer.scope !== 'runtime' || !isSameHostSocket(offer.endpoint, page)) {
    return null
  }
  return offer
}

function isSameHostSocket(endpoint: string, page: DirectEntryPage): boolean {
  const expectedProtocol =
    page.protocol === 'https:' ? 'wss:' : page.protocol === 'http:' ? 'ws:' : null
  try {
    const url = new URL(endpoint)
    return (
      expectedProtocol !== null &&
      url.protocol === expectedProtocol &&
      url.host === page.host &&
      url.username === '' &&
      url.password === ''
    )
  } catch {
    return false
  }
}

export function interpretDirectEntryResponse(
  page: DirectEntryPage,
  response: { status: number; contentType: string | null; retryAfter: string | null },
  bodyText: string | null
): DirectEntryOutcome {
  if (response.status === 429 || response.status === 503) {
    return { kind: 'busy', retryAfterSeconds: parseRetryAfterSeconds(response.retryAfter) }
  }
  if (
    response.status !== 200 ||
    !response.contentType ||
    !JSON_CONTENT_TYPE.test(response.contentType) ||
    bodyText === null
  ) {
    return { kind: 'unavailable' }
  }
  try {
    const parsed: unknown = JSON.parse(bodyText)
    const code = parsed && typeof parsed === 'object' && 'pairing' in parsed ? parsed.pairing : null
    const offer = parseDirectEntryOffer(code, page)
    return offer ? { kind: 'offer', offer } : { kind: 'unavailable' }
  } catch {
    return { kind: 'unavailable' }
  }
}

async function readBoundedText(response: Response): Promise<string | null> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > RESPONSE_MAX_CHARACTERS) {
    return null
  }
  if (!response.body) {
    const text = await response.text()
    return text.length <= RESPONSE_MAX_CHARACTERS ? text : null
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      return text + decoder.decode()
    }
    text += decoder.decode(value, { stream: true })
    if (text.length > RESPONSE_MAX_CHARACTERS) {
      void reader.cancel()
      return null
    }
  }
}

export async function requestDirectEntryOffer(
  page: DirectEntryPage,
  fetchImpl: typeof fetch = fetch
): Promise<DirectEntryOutcome> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetchImpl(`${page.origin}${DIRECT_ENTRY_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal
    })
    const bodyText = response.status === 200 ? await readBoundedText(response) : null
    return interpretDirectEntryResponse(
      page,
      {
        status: response.status,
        contentType: response.headers.get('content-type'),
        retryAfter: response.headers.get('retry-after')
      },
      bodyText
    )
  } catch {
    return { kind: 'unavailable' }
  } finally {
    clearTimeout(timer)
  }
}
