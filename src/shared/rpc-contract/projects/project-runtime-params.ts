import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { OptionalPlainString, OptionalString, requiredString } from '../rpc-param-primitives'
import { OptionalExecutionHostId } from '../workspaces/worktree-params'
import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId,
  parseExecutionHostId
} from '../../execution-host/execution-host'

export const FloorProviderIdentity = lazyZodSchema(() =>
  z.object({
    provider: z.literal('github'),
    owner: requiredString('Missing project owner'),
    repo: requiredString('Missing project repository'),
    host: OptionalString
  })
)

// Client-minted runtime IDs address this machine, never a proxy. Persist local so clients share host identity
// and project/host deduplication works; readers project local back to each client’s own runtime ID.
// Legacy rows keep their existing stamps.
export const RequestedHostId = requiredString('Missing host ID').transform((value, ctx) => {
  const hostId = normalizeExecutionHostId(value)
  if (!hostId) {
    ctx.addIssue({ code: 'custom', message: 'Invalid host ID' })
    return z.NEVER
  }
  return parseExecutionHostId(hostId)?.kind === 'runtime' ? LOCAL_EXECUTION_HOST_ID : hostId
})

export const FloorHostSetupExistingFolder = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    projectProviderIdentity: FloorProviderIdentity.optional(),
    hostId: RequestedHostId,
    path: requiredString('Missing project path'),
    kind: z.enum(['git', 'folder']).optional(),
    displayName: OptionalString,
    setupMethod: z.enum(['imported-existing-folder', 'cloned']).optional()
  })
)

export const FloorHostSetupClone = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    projectProviderIdentity: FloorProviderIdentity.optional(),
    hostId: RequestedHostId,
    url: requiredString('Missing clone URL'),
    destination: requiredString('Missing clone destination'),
    folderName: OptionalString,
    displayName: OptionalString
  })
)

export const LocalWindowsRuntimePreference = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('inherit-global') }),
    z.object({ kind: z.literal('windows-host') }),
    z.object({
      kind: z.literal('wsl'),
      distro: requiredString('Missing WSL distro'),
      git: z.literal('windows-host').optional()
    })
  ])
)

const FloorMemberRpc = lazyZodSchema(() =>
  z.object({
    id: requiredString('Missing member ID'),
    displayName: requiredString('Missing member display name'),
    kind: z.enum(['git', 'folder']),
    repoId: OptionalString,
    sourcePath: OptionalString,
    sourceHostId: OptionalExecutionHostId,
    gitRemoteIdentity: z
      .object({
        canonicalKey: requiredString('Missing remote canonical key'),
        remoteName: requiredString('Missing remote name'),
        remoteUrl: requiredString('Missing remote URL')
      })
      .optional(),
    defaultRemote: OptionalString,
    defaultBaseBranch: OptionalString,
    relativePath: OptionalString,
    description: OptionalString
  })
)

const FloorSecretDeclarationRpc = lazyZodSchema(() =>
  z.object({
    name: requiredString('Missing secret name'),
    description: OptionalString,
    required: z.boolean().optional(),
    stage: z.enum(['build', 'runtime', 'both']).optional()
  })
)

const FloorConfigRpc = lazyZodSchema(() =>
  z.object({
    instructionsPath: OptionalString,
    envVars: z.record(z.string(), z.string()).optional(),
    secretDeclarations: z.array(FloorSecretDeclarationRpc).max(100).optional(),
    secretConnectors: z
      .object({
        awsSecretsManager: z
          .object({
            enabled: z.boolean(),
            roleArn: OptionalString,
            region: requiredString('Missing AWS region'),
            localProfile: OptionalString
          })
          .optional(),
        onepassword: z
          .object({
            enabled: z.boolean(),
            vault: OptionalString,
            connectHost: OptionalString,
            account: OptionalString
          })
          .optional()
      })
      .optional(),
    agentDefaults: z
      .object({
        agent: OptionalString,
        model: OptionalString,
        effort: OptionalString,
        permissionMode: OptionalString
      })
      .optional(),
    mcpServers: z
      .record(
        z.string(),
        z.union([
          z.boolean(),
          z.object({
            enabled: z.boolean().optional(),
            url: OptionalString,
            command: OptionalString,
            args: z.array(z.string()).optional(),
            envVarNames: z.array(z.string()).optional()
          })
        ])
      )
      .optional(),
    disabledSkills: z.record(z.string(), z.boolean()).optional()
  })
)

export const FloorUpdate = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    updates: z.object({
      displayName: OptionalString,
      badgeColor: OptionalString,
      shortCode: OptionalString,
      members: z.array(FloorMemberRpc).max(128).optional(),
      config: FloorConfigRpc.optional(),
      localWindowsRuntimePreference: LocalWindowsRuntimePreference.optional()
    })
  })
)

export const FloorHostSetupCreate = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    hostId: RequestedHostId,
    setupId: OptionalString,
    path: OptionalString,
    kind: z.enum(['git', 'folder']).optional(),
    displayName: OptionalString,
    worktreeBasePath: OptionalString,
    gitUsername: OptionalString,
    setupState: z.enum(['ready', 'not-set-up', 'setting-up', 'error', 'unsupported']).optional(),
    setupMethod: z.enum(['imported-existing-folder', 'cloned', 'provisioned']).optional()
  })
)

// Why `hostId` is optional: older clients omit it, and older hosts strip it (first match by id).
export const FloorHostSetupUpdate = lazyZodSchema(() =>
  z.object({
    setupId: requiredString('Missing setup ID'),
    hostId: RequestedHostId.optional(),
    expectedProjectId: OptionalString,
    expectedUpdatedAt: z.number().int().nonnegative().optional(),
    updates: z.object({
      displayName: OptionalString,
      path: OptionalString,
      worktreeBasePath: OptionalPlainString,
      setupState: z.enum(['ready', 'not-set-up', 'setting-up', 'error', 'unsupported']).optional(),
      setupMethod: z
        .enum(['legacy-repo', 'imported-existing-folder', 'cloned', 'provisioned'])
        .optional(),
      gitUsername: OptionalPlainString,
      kind: z.enum(['git', 'folder']).optional()
    })
  })
)

export const FloorHostSetupDelete = lazyZodSchema(() =>
  z.object({
    setupId: requiredString('Missing setup ID'),
    hostId: RequestedHostId.optional(),
    expectedProjectId: OptionalString,
    expectedUpdatedAt: z.number().int().nonnegative().optional(),
    force: z.boolean().optional()
  })
)

export const FloorSecretBindingsList = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID')
  })
)

export const FloorSecretBindingSet = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({
      projectId: requiredString('Missing project ID'),
      name: requiredString('Missing secret name'),
      kind: z.literal('host-vault'),
      literalValue: requiredString('Missing secret value')
    }),
    z.object({
      projectId: requiredString('Missing project ID'),
      name: requiredString('Missing secret name'),
      kind: z.literal('aws-secrets-manager'),
      secretId: requiredString('Missing AWS secret ID'),
      jsonKey: OptionalString,
      region: OptionalString,
      profile: OptionalString
    }),
    z.object({
      projectId: requiredString('Missing project ID'),
      name: requiredString('Missing secret name'),
      kind: z.literal('onepassword'),
      reference: requiredString('Missing 1Password reference'),
      account: OptionalString
    }),
    z.object({
      projectId: requiredString('Missing project ID'),
      name: requiredString('Missing secret name'),
      kind: z.literal('host-env'),
      envVarName: requiredString('Missing host environment variable name')
    })
  ])
)

export const FloorSecretBindingDelete = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    name: requiredString('Missing secret name')
  })
)

export const FloorSecretsReadinessCheck = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    declarations: z.array(
      z.object({
        name: requiredString('Missing secret name'),
        description: OptionalString,
        required: z.boolean().optional(),
        stage: z.enum(['build', 'runtime', 'both']).optional()
      })
    ),
    fresh: z.boolean().optional()
  })
)
