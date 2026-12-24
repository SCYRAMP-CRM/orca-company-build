import { describe, expect, it, vi } from 'vitest'
import {
  canonicalizeWebClientLocation,
  resolveWebRoute,
  webRoutePath,
  webRouteUrl
} from './web-route'

const offerHash = `#pairing=${encodeURIComponent(
  `orca://pair?code=${Buffer.from(
    JSON.stringify({ v: 2, endpoint: 'ws://127.0.0.1:6768', deviceToken: 't', publicKeyB64: 'k' })
  ).toString('base64url')}`
)}`

function canonicalize(pathname: string, search = '', hash = '', samCrm = false): string | null {
  const replaceState = vi.fn()
  const history = { state: null, replaceState } as unknown as History
  canonicalizeWebClientLocation({ pathname, search, hash }, history, samCrm)
  return replaceState.mock.calls[0]?.[2] ?? null
}

describe('web routes', () => {
  it('opens Orca at the site root, on its own path and on legacy client paths', () => {
    expect(resolveWebRoute({ pathname: '/', search: '', hash: '' })).toBe('orca')
    expect(resolveWebRoute({ pathname: '/', search: '', hash: '#section' })).toBe('orca')
    expect(resolveWebRoute({ pathname: '/', search: '', hash: offerHash })).toBe('orca')
    expect(resolveWebRoute({ pathname: '/orca', search: '', hash: '' })).toBe('orca')
    expect(resolveWebRoute({ pathname: '/orca/', search: '', hash: '' })).toBe('orca')
    expect(resolveWebRoute({ pathname: '/web-index.html', search: '', hash: '' })).toBe('orca')
  })

  it('reaches Home only through its own address', () => {
    expect(resolveWebRoute({ pathname: '/', search: '?page=home', hash: '' })).toBe('home')
    expect(resolveWebRoute({ pathname: '/preview/', search: '?page=home', hash: '' })).toBe('home')
    expect(resolveWebRoute({ pathname: '/', search: '?page=other', hash: '' })).toBe('orca')
    expect(resolveWebRoute({ pathname: '/orca', search: '?page=home', hash: '' })).toBe('orca')
    expect(resolveWebRoute({ pathname: '/', search: '?page=devices', hash: '' })).toBe('orca')
    expect(resolveWebRoute({ pathname: '/', search: '?page=crm', hash: '' })).toBe('crm')
    expect(resolveWebRoute({ pathname: '/preview/', search: '?page=crm', hash: '' })).toBe('crm')
  })

  it('keeps routes under the mount the client is served from', () => {
    expect(webRoutePath('/preview/', 'orca')).toBe('/preview/orca')
    expect(webRoutePath('/preview/orca', 'home')).toBe('/preview/')
    expect(webRoutePath('/preview/web-index.html', 'home')).toBe('/preview/')
    expect(webRouteUrl('/orca', 'home')).toBe('/?page=home')
    expect(webRouteUrl('/preview/orca', 'home')).toBe('/preview/?page=home')
    expect(webRouteUrl('/', 'orca')).toBe('/orca')
    expect(webRouteUrl('/orca', 'crm')).toBe('/?page=crm')
    expect(webRouteUrl('/preview/orca', 'crm')).toBe('/preview/?page=crm')
  })

  it('keeps Features and existing Moving Parts bookmarks under the same mount', () => {
    for (const from of ['/orca', '/preview/orca', '/preview/web-index.html']) {
      const path = from.startsWith('/preview/') ? '/preview/' : '/'
      expect(webRouteUrl(from, 'features')).toBe(`${path}?page=features`)
      for (const query of [
        '?page=features',
        '?page=moving-parts&compare=network',
        '?page=moving-parts&step=3'
      ]) {
        expect(resolveWebRoute({ pathname: path, search: query, hash: '' })).toBe('features')
      }
      expect(canonicalize(path, '?page=features&tab=moving-parts')).toBeNull()
      expect(canonicalize(path, '?page=moving-parts')).toBe(
        `${path}?page=features&tab=moving-parts`
      )
      expect(canonicalize(path, '?page=moving-parts&compare=network', '#detail')).toBe(
        `${path}?page=features&compare=network&tab=moving-parts#detail`
      )
      expect(canonicalize(path, '?page=moving-parts&step=3&tab=features')).toBe(
        `${path}?page=features&step=3&tab=moving-parts`
      )
    }
  })

  it('with SamCRM, sends the old Orca CRM page addresses to the CRM', () => {
    const dev = (pathname: string, search: string, hash = ''): string | null =>
      canonicalize(pathname, search, hash, true)
    for (const section of ['connections', 'models', 'usage', 'devices', 'unknown']) {
      expect(dev('/', `?page=crm&section=${section}`)).toBe('/?page=crm')
    }
    expect(dev('/preview/', '?page=crm&section=files', '#top')).toBe(
      '/preview/?page=crm&path=%2Ffiles#top'
    )
    expect(dev('/', '?page=crm&path=%2Fleads')).toBeNull()
  })

  it('without SamCRM, leaves the Orca CRM page addresses as they are', () => {
    for (const section of ['connections', 'models', 'usage', 'files', 'devices']) {
      expect(canonicalize('/', `?page=crm&section=${section}`)).toBeNull()
    }
  })

  it('moves an old web-index.html link to /orca and keeps its query and pairing fragment', () => {
    expect(canonicalize('/web-index.html', '?from=chat', offerHash)).toBe(
      `/orca?from=chat${offerHash}`
    )
    expect(canonicalize('/web-index.html')).toBe('/orca')
    expect(canonicalize('/preview/web-index.html', '', offerHash)).toBe(`/preview/orca${offerHash}`)
  })

  it('moves the site root, with or without a pairing link, to /orca', () => {
    expect(canonicalize('/', '', offerHash)).toBe(`/orca${offerHash}`)
    expect(canonicalize('/')).toBe('/orca')
    expect(canonicalize('/', '', '#section')).toBe('/orca#section')
  })

  it('leaves clean Orca, Home and nested-orca locations alone', () => {
    expect(canonicalize('/orca', '', offerHash)).toBeNull()
    expect(canonicalize('/', '?page=home')).toBeNull()
    expect(canonicalize('/', '?page=crm')).toBeNull()
    expect(canonicalize('/', '?page=devices')).toBe('/orca?page=devices')
    expect(canonicalize('/orca/web-index.html', '', offerHash)).toBeNull()
  })
})
