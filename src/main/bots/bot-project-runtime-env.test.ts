import { describe, expect, it } from 'vitest'
import type { Floor, FloorHostSetup } from '../../shared/project/project-types'
import { FloorSecretResolver } from '../credentials/project-secrets/project-secret-resolver'
import type {
  FloorRuntimeContextStore,
  ResolveFloorRuntimeContextArgs
} from '../runtime/project-context/project-runtime-context-resolver'
import { resolveBotFloorRuntimeEnv } from './bot-project-runtime-env'
import { makeTestBot } from './bot.test-fixture'
import { botSatelliteSessions, sessionSkillKey } from './bot-satellite-sessions'

it('keeps skill directories and project grants separate across parallel Floor sessions', () => {
  const bot = { ...makeTestBot(), id: 'agent', projectId: 'old', projectSecretGrants: ['SAMPLE'] }
  const scope = {
    instanceId: bot.id,
    role: 'lead' as const,
    floorId: 'alpha',
    workspaceId: 'folder:lead'
  }
  const { sessionBot } = botSatelliteSessions(
    () => bot,
    (id) => (id === 'lead' ? scope : null)
  )
  expect(sessionBot(bot.id, 'lead')?.projectId).toBe('alpha')
  expect(sessionBot(bot.id, 'lead')?.projectSecretGrants).toBeUndefined()
  expect(sessionBot(bot.id, 'home')?.projectSecretGrants).toEqual(['SAMPLE'])
  expect(sessionSkillKey(bot.id, scope)).toBe('agent-folder:lead')
  expect(sessionSkillKey(bot.id, { ...scope, workspaceId: 'folder:other' })).toBe(
    'agent-folder:other'
  )
  expect(sessionSkillKey(bot.id, null)).toBe('agent')
})

const sampleProject: Floor = {
  id: 'proj_bot',
  displayName: 'Bot Project',
  badgeColor: '#3b82f6',
  sourceRepoIds: ['repo-api'],
  members: [
    { id: 'm1', displayName: 'api', kind: 'git', repoId: 'repo-api' },
    { id: 'm2', displayName: 'docs', kind: 'git', repoId: 'repo-docs' }
  ],
  config: {
    envVars: { APP_ENV: 'staging' },
    secretDeclarations: [
      { name: 'API_KEY', required: true },
      { name: 'UNBOUND_SECRET', required: true }
    ]
  },
  createdAt: 1,
  updatedAt: 1
}

function makeStore(): FloorRuntimeContextStore {
  const setup: FloorHostSetup = {
    id: 'setup-1',
    projectId: 'proj_bot',
    repoId: 'repo-api',
    hostId: 'local',
    displayName: 'api',
    path: '/tmp/api',
    setupState: 'ready',
    setupMethod: 'legacy-repo',
    createdAt: 1,
    updatedAt: 1
  }
  return {
    getRepo: () => undefined,
    getProjects: () => [sampleProject],
    getProjectHostSetups: () => [setup]
  }
}

function makeSecretResolver(): NonNullable<ResolveFloorRuntimeContextArgs['resolveSecrets']> {
  const resolver = new FloorSecretResolver({
    readHostVaultSecret: async () => 'secret-api-value'
  })
  return (args) =>
    resolver.resolve({
      projectId: args.projectId,
      declarations: args.declarations,
      stage: args.stage,
      bindings: [
        {
          projectId: 'proj_bot',
          hostId: 'local',
          name: 'API_KEY',
          value: { kind: 'host-vault', sealedRef: 'api' },
          updatedAt: 1
        }
      ]
    })
}

describe('resolveBotProjectRuntimeEnv', () => {
  it('leaves standalone bots without projectId untouched', async () => {
    const res = await resolveBotFloorRuntimeEnv({
      bot: { id: 'bot-1', skillProjects: ['repo-local'] },
      store: makeStore(),
      isOwnerTurn: true,
      resolveSecrets: makeSecretResolver()
    })
    expect(res).toEqual({ env: {}, effectiveSkillRepoIds: ['repo-local'] })
  })

  it('injects granted secrets only on owner turns and fails closed when a granted secret is unbound', async () => {
    const store = makeStore()
    const resolveSecrets = makeSecretResolver()

    const ownerOk = await resolveBotFloorRuntimeEnv({
      bot: {
        id: 'bot-2',
        projectId: 'proj_bot',
        projectSecretGrants: ['API_KEY'],
        skillProjects: ['repo-extra']
      },
      store,
      isOwnerTurn: true,
      resolveSecrets
    })
    expect(ownerOk.env).toEqual({ APP_ENV: 'staging', API_KEY: 'secret-api-value' })
    expect(ownerOk.effectiveSkillRepoIds).toEqual(['repo-api', 'repo-docs', 'repo-extra'])

    const nonOwner = await resolveBotFloorRuntimeEnv({
      bot: {
        id: 'bot-2',
        projectId: 'proj_bot',
        projectSecretGrants: ['API_KEY', 'UNBOUND_SECRET']
      },
      store,
      isOwnerTurn: false,
      resolveSecrets
    })
    expect(nonOwner.env).toEqual({ APP_ENV: 'staging' })

    await expect(
      resolveBotFloorRuntimeEnv({
        bot: {
          id: 'bot-2',
          projectId: 'proj_bot',
          projectSecretGrants: ['UNBOUND_SECRET']
        },
        store,
        isOwnerTurn: true,
        resolveSecrets
      })
    ).rejects.toThrow(/UNBOUND_SECRET/)
  })
})
