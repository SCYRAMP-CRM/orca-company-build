import { z } from 'zod'
import { isQualifiedPluginKey } from '../../plugins/frames/plugin-tab-key'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

const SETUP_SETTINGS_PANES = [
  'orca-account',
  'integrations',
  'mcp-servers',
  'plugins',
  'artifacts',
  'share-skills',
  'bots'
] as const

export const SetupSettingsParams = lazyZodSchema(() =>
  z
    .strictObject({
      pane: z.enum(SETUP_SETTINGS_PANES),
      plugin: z
        .strictObject({
          key: z.string().max(160).refine(isQualifiedPluginKey),
          catalog: z.enum(['official', 'community']).default('official')
        })
        .optional()
    })
    .refine(({ pane, plugin }) => pane === 'plugins' || plugin === undefined, {
      message: 'Plugin selection requires the Plugins Settings pane.'
    })
)

export type SetupSettingsTarget = z.infer<typeof SetupSettingsParams>
