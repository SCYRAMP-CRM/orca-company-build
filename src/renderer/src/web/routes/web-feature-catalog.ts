import {
  APP_RAIL_DESTINATION_IDS,
  appRailDestinationLabel
} from '@/components/app-rail/app-rail-layout'
import {
  curatedComposioApps,
  directAppLine,
  DIRECT_APPS
} from '@/components/bots/apps/bot-app-catalog'
import { BOT_CONNECTORS } from '@/components/bots/bot-connectors'
import { getCmdJQuickActions } from '@/components/cmd-j/quick-actions'
import {
  getSettingsSectionSearchEntries,
  type SettingsSearchEntry
} from '@/components/settings/search/settings-search'
import { buildSettingsNavigationMetadata } from '@/components/settings/navigation/useSettingsNavigationMetadata'
import type { Translate } from '@/i18n/use-translate'
import { FEATURE_WALL_TILES } from '../../../../shared/feature-education/explore/feature-wall-tiles'
import { samCrmFeatures } from './sam-crm-features'
import { webRouteChoices } from './web-route-search-model'
import type { FeatureDefinition, FeatureStatus } from './web-feature-definition'
import type { WebDevDestination, WebRoute } from './web-route'

export type FeatureDestination =
  | { route: WebRoute; samCrm?: string }
  | { devPage: WebDevDestination }
export type CatalogFeature = FeatureDefinition & {
  source: 'web' | 'rail' | 'settings' | 'command' | 'tour' | 'connector' | 'declared'
  destination?: FeatureDestination
  searchEntries?: SettingsSearchEntry[]
}

// Vite watches additions, edits and removals of these declarations in normal builds.
const declarations = import.meta.glob<(t: Translate) => readonly FeatureDefinition[]>(
  '../../**/*.feature.ts',
  { eager: true, import: 'default' }
)

function settingsFeatures(t: Translate): CatalogFeature[] {
  // Enumerate product settings with empty account data. Capability switches only expose static
  // metadata; seeing a setting in the catalog does not imply a connected host or account.
  const capabilities = {
    repos: [],
    isLinearConnected: true,
    mcpServersAvailable: true,
    mobileEmulatorCreationEnabled: true,
    managedBrowserCreationEnabled: true,
    showAgentDashboardExperiment: true,
    defaultWorktreeHostAvailable: true
  }
  const web = buildSettingsNavigationMetadata(
    { ...capabilities, isWebClient: true, isWindows: false, isMac: false },
    t
  )
  const desktop = [
    ...buildSettingsNavigationMetadata(
      { ...capabilities, isWebClient: false, isWindows: true, isMac: false },
      t
    ),
    ...buildSettingsNavigationMetadata(
      { ...capabilities, isWebClient: false, isWindows: false, isMac: true },
      t
    )
  ]
  const webIds = new Set(web.map((section) => section.id))
  // Preserve the web title and collect setting names from the supported platforms into search.
  const byId = new Map<string, CatalogFeature>()
  for (const section of [...web, ...desktop]) {
    const searchEntries = getSettingsSectionSearchEntries(section)
    const previous = byId.get(section.id)
    if (previous) {
      previous.searchEntries?.push(...searchEntries)
      continue
    }
    byId.set(section.id, {
      id: `settings:${section.id}`,
      source: 'settings',
      title: section.title,
      description: section.description,
      group: section.id === 'drive' ? 'crm' : 'settings',
      status:
        section.group === 'experimental'
          ? 'preview'
          : section.group === 'setup' || section.id === 'drive' || section.id === 'devices'
            ? 'setup'
            : 'available',
      location: webIds.has(section.id)
        ? t('web.features.locations.settings', 'Settings')
        : t('web.features.locations.desktopSettings', 'Desktop Settings'),
      destination: section.id === 'drive' ? { devPage: 'drive' } : undefined,
      searchEntries
    })
  }
  return [...byId.values()]
}

function connectorFeatures(t: Translate): CatalogFeature[] {
  const area = t('web.features.locations.botConnectors', 'Bot Home · Add a connector')
  const forBot = t('web.features.locations.botApps', 'Bot Home · Add an app')
  return [
    ...BOT_CONNECTORS.map((connector): CatalogFeature => {
      const app = DIRECT_APPS.find(
        (entry) => entry.route === 'connector' && entry.connector === connector.id
      )
      return {
        id: `connector:${connector.id}`,
        source: 'connector',
        title: connector.label,
        description: app
          ? directAppLine(app)
          : t('web.features.connectorDescription', 'Connect this service to a bot.'),
        group: 'integrations',
        status: connector.available ? 'setup' : 'planned',
        location: area
      }
    }),
    ...DIRECT_APPS.flatMap((app): CatalogFeature[] =>
      app.route === 'mcp'
        ? [
            {
              id: `mcp-app:${app.id}`,
              source: 'connector',
              title: app.name,
              description: directAppLine(app),
              group: 'integrations',
              status: 'setup',
              location: forBot
            }
          ]
        : []
    ),
    ...curatedComposioApps(new Set()).map((app): CatalogFeature => ({
      id: `composio:${app.slug}`,
      source: 'connector',
      title: app.name,
      description: app.line,
      group: 'integrations',
      status: 'setup',
      location: t('web.features.locations.composio', 'Bot Home · Composio')
    }))
  ]
}

export function buildWebFeatureCatalog(
  t: Translate,
  crmEnabled: boolean,
  samCrm = false
): CatalogFeature[] {
  const statusForRail = (id: (typeof APP_RAIL_DESTINATION_IDS)[number]): FeatureStatus =>
    id === 'plugins' ? 'preview' : id === 'mobile' ? 'setup' : 'available'
  const entries: CatalogFeature[] = [
    ...webRouteChoices(t).map((page): CatalogFeature => ({
      id: `web:${page.route}`,
      source: 'web',
      title: page.label,
      description: page.hint,
      group: 'pages',
      status: page.route === 'crm' && !samCrm ? 'setup' : 'available',
      destination: page.route === 'features' ? undefined : { route: page.route }
    })),
    ...APP_RAIL_DESTINATION_IDS.map((id): CatalogFeature => ({
      id: `rail:${id}`,
      source: 'rail',
      title: appRailDestinationLabel(t, id),
      description: '',
      group: 'pages',
      status: statusForRail(id),
      location:
        id === 'plugins'
          ? t('web.features.locations.desktopNavigation', 'Desktop navigation')
          : t('web.features.locations.orcaNavigation', 'Orca navigation')
    })),
    ...settingsFeatures(t),
    ...getCmdJQuickActions().map((command): CatalogFeature => ({
      id: `command:${command.id}`,
      source: 'command',
      title: command.title,
      description: command.description,
      group: 'commands',
      status: 'available',
      location: t('web.features.locations.commandPalette', 'Command palette'),
      keywords: command.verbKeywords
    })),
    ...FEATURE_WALL_TILES.map((tile): CatalogFeature => ({
      id: `tour:${tile.id}`,
      source: 'tour',
      title: tile.title,
      description: tile.caption,
      group: 'workbench',
      status: tile.kind === 'agent-status-mockup' ? 'preview' : 'available',
      location: t('web.features.locations.orcaTour', 'Orca product tour')
    })),
    ...connectorFeatures(t),
    ...Object.values(declarations)
      .flatMap((define) => define(t))
      .map((entry): CatalogFeature => ({
        ...entry,
        source: 'declared'
      }))
  ]
  if (crmEnabled) {
    entries.push({
      id: 'crm:files',
      source: 'web',
      title: t('web.features.crmFiles', 'CRM Files'),
      description: t(
        'web.features.crmFilesDescription',
        'Browse allowed CRM projects and folders, inspect versions, and download files.'
      ),
      group: 'crm',
      status: samCrm ? 'available' : 'setup',
      destination: samCrm ? { route: 'crm', samCrm: '/files' } : { devPage: 'crm-files' }
    })
  }
  if (samCrm) {
    entries.push(...samCrmFeatures(t))
  }
  const ids = new Set<string>()
  for (const entry of entries) {
    if (ids.has(entry.id)) {
      throw new Error(`Duplicate Orca feature ID: ${entry.id}`)
    }
    ids.add(entry.id)
  }
  return entries
}
