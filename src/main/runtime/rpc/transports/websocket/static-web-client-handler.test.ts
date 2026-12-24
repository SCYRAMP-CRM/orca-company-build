import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createStaticWebClientHandler } from './static-web-client-handler'

describe('static web client handler routes', () => {
  let root: string
  let server: Server
  let origin: string

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'orca-static-web-'))
    mkdirSync(join(root, 'assets'))
    writeFileSync(join(root, 'web-index.html'), '<!doctype html><title>client</title>')
    writeFileSync(join(root, 'assets', 'app.js'), 'export {}')
    writeFileSync(join(root, 'orcad-server.js'), 'secret')
    server = createServer(createStaticWebClientHandler(root))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
    rmSync(root, { recursive: true, force: true })
  })

  async function get(path: string, method = 'GET'): Promise<{ status: number; body: string }> {
    const response = await fetch(`${origin}${path}`, { method, redirect: 'manual' })
    return { status: response.status, body: await response.text() }
  }

  it.each(['/', '/orca', '/orca?from=search', '/web-index.html', '/proxy/web-index.html'])(
    'serves the client page at %s',
    async (path) => {
      expect(await get(path)).toEqual({ status: 200, body: '<!doctype html><title>client</title>' })
    }
  )

  it('answers HEAD for the Orca route without a body', async () => {
    expect(await get('/orca', 'HEAD')).toEqual({ status: 200, body: '' })
  })

  it.each([
    '/orca/',
    '/orca/anything',
    '/Orca',
    '/orcax',
    '/orca%2F..%2Forcad-server.js',
    '/orca/../orcad-server.js',
    '/orcad-server.js',
    '/preview/orca'
  ])('does not serve %s', async (path) => {
    expect((await get(path)).status).not.toBe(200)
  })

  it('keeps serving bundled assets', async () => {
    expect(await get('/assets/app.js')).toEqual({ status: 200, body: 'export {}' })
  })
})
