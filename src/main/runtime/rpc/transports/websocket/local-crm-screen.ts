// Why: this computer may add its own CRM screen to the web client. The screen's files and the CRM pages stay in the
// profile folder, so a release carries none of them, and without the switch file nothing here changes.
import { existsSync, readFileSync } from 'node:fs'
import type { IncomingMessage, RequestListener } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { NOTES_RELAY_PREFIX, cookieValue, route } from './crm-notes-relay-parts'

const SWITCH_FILE = 'crm-app.json'
const ENTRY = ['crm-app', 'sam-crm-app.mjs']
// The cookie the screen's CRM sign-in sets (sam-crm-app.mjs).
const SESSION_COOKIE = '__Host-orca_crm_frame'

type LocalCrmApp = { handle: RequestListener }

function isScreenPath(url: string | undefined): boolean {
  const path = url?.split('?', 1)[0] ?? ''
  return (
    path === '/sam-crm' ||
    path.startsWith('/sam-crm/') ||
    path.startsWith('/orca-samcrm/') ||
    path === '/orca-sign-in' ||
    path === '/orca-sign-out' ||
    path === '/orca-auth/profile'
  )
}

/**
 * The Notes relay answers the same `/sam-crm/api/` addresses for Orca's own page and the phone apps. The screen takes
 * only what SamCRM's pages ask for, and their downloads opened without a referrer; everything else goes on as before.
 */
function isForScreen(request: IncomingMessage): boolean {
  const url = request.url ?? ''
  if (!isScreenPath(url)) {
    return false
  }
  const path = url.split('?', 1)[0]
  if (!path.startsWith(NOTES_RELAY_PREFIX)) {
    return true
  }
  const referrer = request.headers.referer
  if (referrer) {
    return URL.canParse(referrer) && new URL(referrer).pathname.startsWith('/sam-crm/')
  }
  return (
    !route(request.method ?? '', path) &&
    cookieValue(request.headers.cookie, SESSION_COOKIE) !== null
  )
}

async function loadApp(userDataPath: string): Promise<LocalCrmApp> {
  const settings = readFileSync(join(userDataPath, SWITCH_FILE), 'utf8').replace(/^\uFEFF/, '')
  const module = await import(pathToFileURL(join(userDataPath, ...ENTRY)).href)
  return module.createApp(JSON.parse(settings))
}

export function createLocalCrmScreen(userDataPath: string | undefined) {
  let app: Promise<LocalCrmApp | null> | null = null
  return {
    /** Removing or renaming the switch file turns the screen off without a restart. */
    handles(request: IncomingMessage): boolean {
      return (
        Boolean(userDataPath) &&
        isForScreen(request) &&
        existsSync(join(userDataPath as string, SWITCH_FILE))
      )
    },
    async handle(...[request, response]: Parameters<RequestListener>): Promise<boolean> {
      app ??= loadApp(userDataPath as string).catch((error: unknown) => {
        console.warn('[crm-screen] not loaded:', String(error))
        app = null
        return null
      })
      const loaded = await app
      loaded?.handle(request, response)
      return loaded !== null
    }
  }
}
