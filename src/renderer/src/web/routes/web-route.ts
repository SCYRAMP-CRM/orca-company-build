export const WEB_ROUTES = [
  'home',
  'orca',
  'crm',
  'features',
  'chats',
  'agents',
  'whatsapp'
] as const
export type WebRoute = (typeof WEB_ROUTES)[number]

type RouteLocation = Pick<Location, 'pathname' | 'search' | 'hash'>

const WEB_CLIENT_FILE = 'web-index.html'
const ORCA_SEGMENT = 'orca'

function endsWithOrcaSegment(pathname: string): boolean {
  return pathname.replace(/\/+$/, '').split('/').pop() === ORCA_SEGMENT
}

function isOrcaPath(pathname: string): boolean {
  return pathname.endsWith(`/${WEB_CLIENT_FILE}`) || endsWithOrcaSegment(pathname)
}

/**
 * Why path-suffix rules: the client is also served under a proxy prefix (`/preview/`), and every
 * pairing link the runtime issues ends in `/web-index.html`, so those paths stay the Orca route.
 */
export function resolveWebRoute(location: RouteLocation): WebRoute {
  if (isOrcaPath(location.pathname)) {
    return 'orca'
  }
  // Why: the site root opens Orca, so a visitor of the shared server never lands on the Home page;
  // Home keeps its own address so refresh and Back still return to it.
  const page = new URLSearchParams(location.search).get('page')
  if (page === 'moving-parts') {
    return 'features'
  }
  return WEB_ROUTES.find((route) => route === page) ?? 'orca'
}

function webRouteBase(pathname: string): string {
  if (pathname.endsWith(`/${WEB_CLIENT_FILE}`)) {
    return pathname.slice(0, -WEB_CLIENT_FILE.length)
  }
  if (endsWithOrcaSegment(pathname)) {
    return pathname.replace(/\/+$/, '').slice(0, -ORCA_SEGMENT.length)
  }
  return pathname.endsWith('/') ? pathname : pathname.slice(0, pathname.lastIndexOf('/') + 1)
}

/** The path of a route next to where this client is mounted, so `/preview/` stays under `/preview/`. */
export function webRoutePath(pathname: string, route: WebRoute): string {
  const base = webRouteBase(pathname)
  return route === 'orca' ? `${base}${ORCA_SEGMENT}` : base
}

/** The address to push for a route: Orca is the mount's `orca` path, Home is the mount root marked `?page=home`. */
export function webRouteUrl(pathname: string, route: WebRoute): string {
  const path = webRoutePath(pathname, route)
  return route === 'orca' ? path : `${path}?page=${encodeURIComponent(route)}`
}

export const WEB_DEV_DESTINATIONS = {
  'crm-files': { route: 'crm', parameter: 'section', value: 'files' },
  drive: { route: 'orca', parameter: 'settings', value: 'drive' }
} as const satisfies Record<string, { route: WebRoute; parameter: string; value: string }>

export type WebDevDestination = keyof typeof WEB_DEV_DESTINATIONS

export function webDevDestinationUrl(pathname: string, destination: WebDevDestination): string {
  const { route, parameter, value } = WEB_DEV_DESTINATIONS[destination]
  const url = webRouteUrl(pathname, route)
  return `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams({ [parameter]: value })}`
}

export function matchesWebDevDestination(
  params: URLSearchParams,
  destination: WebDevDestination
): boolean {
  const { parameter, value } = WEB_DEV_DESTINATIONS[destination]
  return params.get(parameter) === value
}

/**
 * With SamCRM, Orca's own CRM page (`?page=crm&section=…`) is not shown: Files is the CRM's Files screen, and
 * every other section opens the CRM. Without SamCRM that page and its addresses stay.
 */
function legacyCrmSectionUrl(pathname: string, params: URLSearchParams): string | null {
  const section = params.get('section')
  if (params.get('page') !== 'crm' || section === null) {
    return null
  }
  params.delete('section')
  if (section === 'files') {
    params.set('path', '/files')
  }
  return `${pathname}?${params}`
}

/**
 * Rewrites legacy links without adding a history entry.
 * Pairing links keep their query and fragment for the pairing flow.
 */
export function canonicalizeWebClientLocation(
  location: RouteLocation,
  history: History,
  samCrm = false
): void {
  const { pathname, search, hash } = location
  // Why: a client mounted under `/orca/` already is on the Orca path; `/orca/orca` would be a different page.
  if (endsWithOrcaSegment(pathname) || endsWithOrcaSegment(webRouteBase(pathname))) {
    return
  }
  if (!isOrcaPath(pathname)) {
    const params = new URLSearchParams(search)
    if (params.get('page') === 'moving-parts') {
      params.set('page', 'features')
      params.set('tab', 'moving-parts')
      history.replaceState(history.state, '', `${pathname}?${params}${hash}`)
      return
    }
    const crm = samCrm ? legacyCrmSectionUrl(pathname, params) : null
    if (crm) {
      history.replaceState(history.state, '', `${crm}${hash}`)
      return
    }
  }
  if (resolveWebRoute(location) !== 'orca') {
    return
  }
  history.replaceState(history.state, '', `${webRoutePath(pathname, 'orca')}${search}${hash}`)
}
