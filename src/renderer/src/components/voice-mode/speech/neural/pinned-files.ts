// Downloads a pinned file once, keeps it in Cache Storage, and hands out its bytes only after
// they matched the pinned SHA-256 (on every load, cached or not).
import { VoiceFailure } from '../../voice-failure'
import type { PinnedFile } from './phonon-pins'

export const NEURAL_CACHE_NAME = 'orca-voice-neural-v1'

export type PinnedFileDeps = {
  fetch: (url: string, init: RequestInit) => Promise<Response>
  digest: (bytes: ArrayBuffer) => Promise<ArrayBuffer>
  openCache: () => Promise<Cache | null>
}

export const BROWSER_PINNED_FILE_DEPS: PinnedFileDeps = {
  fetch: (url, init) => fetch(url, init),
  digest: (bytes) => crypto.subtle.digest('SHA-256', bytes),
  openCache: async () => {
    try {
      return typeof caches === 'undefined' ? null : await caches.open(NEURAL_CACHE_NAME)
    } catch {
      return null
    }
  }
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function base64(hexDigest: string): string {
  const bytes = hexDigest.match(/../g)?.map((pair) => Number.parseInt(pair, 16)) ?? []
  return btoa(String.fromCharCode(...bytes))
}

async function matches(
  file: PinnedFile,
  bytes: ArrayBuffer,
  deps: PinnedFileDeps
): Promise<boolean> {
  return bytes.byteLength === file.size && hex(await deps.digest(bytes)) === file.sha256
}

export async function loadPinnedFile(
  file: PinnedFile,
  deps: PinnedFileDeps = BROWSER_PINNED_FILE_DEPS
): Promise<ArrayBuffer> {
  const cache = await deps.openCache()
  const cached = await cache?.match(file.url).catch(() => undefined)
  if (cached) {
    const bytes = await cached.arrayBuffer()
    if (await matches(file, bytes, deps)) {
      return bytes
    }
    await cache?.delete(file.url).catch(() => false)
  }
  let response: Response
  try {
    response = await deps.fetch(file.url, {
      credentials: 'omit',
      integrity: `sha256-${base64(file.sha256)}`
    })
  } catch {
    throw new VoiceFailure('tts-unavailable', `download failed: ${file.url}`)
  }
  if (!response.ok) {
    throw new VoiceFailure('tts-unavailable', `download failed (${response.status}): ${file.url}`)
  }
  const bytes = await response.arrayBuffer()
  if (!(await matches(file, bytes, deps))) {
    throw new VoiceFailure('tts-unavailable', `download did not match its pinned hash: ${file.url}`)
  }
  await cache?.put(file.url, new Response(bytes.slice(0))).catch(() => undefined)
  return bytes
}
