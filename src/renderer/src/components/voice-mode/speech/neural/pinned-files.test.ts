import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { VoiceFailure } from '../../voice-failure'
import { loadPinnedFile, type PinnedFileDeps } from './pinned-files'

const GOOD = new TextEncoder().encode('the pinned bytes')
const pin = {
  url: 'https://example.test/model.bin',
  size: GOOD.byteLength,
  sha256: createHash('sha256').update(GOOD).digest('hex')
}

function deps(body: Uint8Array, cache = new Map<string, Uint8Array>()) {
  const requests: RequestInit[] = []
  const result: PinnedFileDeps = {
    fetch: async (_url, init) => {
      requests.push(init)
      return new Response(body.slice())
    },
    digest: async (bytes) => {
      const digest = createHash('sha256').update(new Uint8Array(bytes)).digest()
      return digest.buffer.slice(digest.byteOffset, digest.byteOffset + digest.byteLength)
    },
    openCache: async () =>
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: loadPinnedFile uses only match, put and delete, all provided here.
      ({
        match: async (url: string) => {
          const hit = cache.get(url)
          return hit ? new Response(hit.slice()) : undefined
        },
        put: async (url: string, response: Response) => {
          cache.set(url, new Uint8Array(await response.arrayBuffer()))
        },
        delete: async (url: string) => cache.delete(url)
      }) as unknown as Cache
  }
  return { deps: result, requests, cache }
}

describe('pinned files', () => {
  it('hands out bytes that match the pinned hash, asks for subresource integrity, and caches them', async () => {
    const harness = deps(GOOD)
    const bytes = await loadPinnedFile(pin, harness.deps)
    expect(new Uint8Array(bytes)).toEqual(GOOD)
    expect(harness.requests[0]).toMatchObject({
      credentials: 'omit',
      integrity: `sha256-${Buffer.from(pin.sha256, 'hex').toString('base64')}`
    })
    expect(harness.cache.get(pin.url)).toEqual(GOOD)
  })

  it('refuses a download that does not match, and never caches it', async () => {
    const tampered = new TextEncoder().encode('the pinned bytez')
    const harness = deps(tampered)
    await expect(loadPinnedFile(pin, harness.deps)).rejects.toBeInstanceOf(VoiceFailure)
    await expect(loadPinnedFile(pin, harness.deps)).rejects.toMatchObject({
      voiceError: { code: 'tts-unavailable' }
    })
    expect(harness.cache.size).toBe(0)
  })

  it('drops a cached copy that no longer matches and downloads again', async () => {
    const harness = deps(GOOD, new Map([[pin.url, new TextEncoder().encode('stale cached copy')]]))
    const bytes = await loadPinnedFile(pin, harness.deps)
    expect(new Uint8Array(bytes)).toEqual(GOOD)
    expect(harness.requests).toHaveLength(1)
  })

  it('serves a matching cached copy without the network', async () => {
    const harness = deps(new Uint8Array(), new Map([[pin.url, GOOD]]))
    expect(new Uint8Array(await loadPinnedFile(pin, harness.deps))).toEqual(GOOD)
    expect(harness.requests).toHaveLength(0)
  })
})
