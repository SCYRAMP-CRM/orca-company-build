// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { APP_RAIL_DESTINATION_IDS } from '@/components/app-rail/app-rail-layout'
import { getCmdJQuickActions } from '@/components/cmd-j/quick-actions'
import { translate } from '@/i18n/i18n'
import { buildWebFeatureCatalog } from './web-feature-catalog'
import {
  matchesWebDevDestination,
  resolveWebRoute,
  WEB_DEV_DESTINATIONS,
  WEB_ROUTES,
  webDevDestinationUrl,
  webRouteUrl
} from './web-route'

it('keeps registered features unique and internal destinations compatible with production routing', () => {
  // Dev: the CRM sign-in gate and SamCRM are both there.
  const metas = ['orca-crm-gated', 'orca-sam-crm'].map((name) => {
    const meta = document.createElement('meta')
    meta.name = name
    meta.content = 'dev'
    document.head.append(meta)
    return meta
  })
  try {
    const catalog = buildWebFeatureCatalog(translate, true, true)
    const ids = catalog.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of [
      ...WEB_ROUTES.map((route) => `web:${route}`),
      ...APP_RAIL_DESTINATION_IDS.map((route) => `rail:${route}`),
      ...getCmdJQuickActions().map((command) => `command:${command.id}`)
    ]) {
      expect(ids).toContain(id)
    }
    expect(
      catalog
        .flatMap(({ destination }) =>
          destination && 'devPage' in destination ? [destination.devPage] : []
        )
        .sort()
    ).toEqual(['drive'])

    for (const { destination, status } of catalog) {
      if (!destination) {
        continue
      }
      expect(status).not.toBe('planned')
      if ('route' in destination) {
        const url = new URL(webRouteUrl('/preview/', destination.route), 'https://example.test')
        expect(resolveWebRoute(url)).toBe(destination.route)
      } else {
        const { devPage } = destination
        const url = new URL(webDevDestinationUrl('/preview/', devPage), 'https://example.test')
        expect(resolveWebRoute(url)).toBe(WEB_DEV_DESTINATIONS[devPage].route)
        expect(matchesWebDevDestination(url.searchParams, devPage)).toBe(true)
      }
    }
  } finally {
    metas.forEach((meta) => meta.remove())
  }
  // Without SamCRM, CRM Files stays a section of Orca's own CRM page.
  expect(
    buildWebFeatureCatalog(translate, true)
      .flatMap(({ destination }) =>
        destination && 'devPage' in destination ? [destination.devPage] : []
      )
      .sort()
  ).toEqual(['crm-files'])
  // Build has neither the gate nor SamCRM: its CRM page is listed, with nothing that needs a CRM sign-in.
  const build = buildWebFeatureCatalog(translate, false)
  expect(build.some(({ destination }) => destination && 'devPage' in destination)).toBe(false)
  expect(build.map((entry) => entry.id)).toContain('web:crm')
})
