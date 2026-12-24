import { readFile } from 'node:fs/promises'
import { createServer as http } from 'node:http'
import { createServer as https } from 'node:https'
import type { WebClientService } from './static-web-client-handler'
import { createWebClientListener } from './web-client-listener'

export async function createWebTransportServer(host: string, port: number, webClient?: WebClientService) {
  const listener = createWebClientListener(webClient)
  const cert = process.env.ORCA_WINDOWS_SERVE_CERT
  const key = process.env.ORCA_WINDOWS_SERVE_KEY
  if (!cert && !key) {
    return http(listener)
  }
  if (
    process.platform !== 'win32' ||
    !process.versions.electron ||
    !process.send ||
    process.env.ORCA_WINDOWS_PREVIEW_SUPERVISED !== '1' ||
    !process.argv.includes('--serve-no-pairing') ||
    !process.argv.includes('--serve') ||
    !cert ||
    !key ||
    host !== '127.0.0.1' ||
    !port
  ) {
    throw new Error('Direct Windows TLS requires a pinned loopback Electron serve endpoint.')
  }
  return https(
    { cert: await readFile(cert), key: await readFile(key), minVersion: 'TLSv1.2' },
    listener
  )
}
