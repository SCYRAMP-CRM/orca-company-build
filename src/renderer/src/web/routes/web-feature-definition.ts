export const FEATURE_GROUPS = [
  'pages',
  'workspaces',
  'workbench',
  'chat',
  'voice',
  'bots',
  'automations',
  'integrations',
  'crm',
  'commands',
  'settings'
] as const

export const FEATURE_STATUSES = ['available', 'setup', 'preview', 'planned'] as const

export type FeatureGroup = (typeof FEATURE_GROUPS)[number]
export type FeatureStatus = (typeof FEATURE_STATUSES)[number]

/** Register in the owning catalog first. Otherwise export these from a colocated *.feature.ts. */
export type FeatureDefinition = {
  id: string
  title: string
  description: string
  group: FeatureGroup
  status: FeatureStatus
  location?: string
  keywords?: string[]
}
