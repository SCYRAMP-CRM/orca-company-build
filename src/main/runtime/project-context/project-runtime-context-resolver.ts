import fs from 'node:fs/promises'
import path from 'node:path'
import type { Store } from '../../persistence/loading-store/store'
import type { Floor } from '../../../shared/project/project-types'
import type {
  FloorMcpServerEntry,
  FloorSecretConnectorsConfig,
  FloorSecretDeclaration
} from '../../../shared/project/project-config-types'
import { getRepoRoutingConnectionId } from '../../../shared/execution-host/execution-host'
import { parseOrcaYaml } from '../../../shared/workspace-setup/orca-yaml'
import { getHostFloorSecretBindingStore } from '../../credentials/project-secrets/host-project-secret-binding-store'
import {
  isAllowedFloorSecretEnvName,
  mergeSecretDeclarations
} from '../../credentials/project-secrets/project-runtime-secret-env'
import type { FloorSecretReadinessResult } from '../../../shared/project/secrets/project-secret-types'

export type FloorRuntimePrincipal =
  | { kind: 'user-terminal' }
  | { kind: 'agent' }
  | { kind: 'bot'; isOwnerTurn: boolean; secretGrants?: readonly string[] }

export type FloorRuntimeContextStore = Pick<
  Store,
  'getRepo' | 'getProjects' | 'getProjectHostSetups'
>

export type ResolveFloorRuntimeContextArgs = {
  store: FloorRuntimeContextStore | undefined
  repoId?: string
  projectId?: string
  principal: FloorRuntimePrincipal
  stage?: 'build' | 'runtime'
  /** Optional wall-clock budget for external secret resolution so interactive terminals never hang. */
  timeoutMs?: number
  resolveSecrets?: (args: {
    projectId: string
    declarations: readonly FloorSecretDeclaration[]
    connectors?: FloorSecretConnectorsConfig
    stage: 'build' | 'runtime'
  }) => Promise<FloorSecretReadinessResult>
}

export type ResolvedFloorRuntimeContext = {
  project: Floor | null
  env: Record<string, string>
  missingRequiredSecrets: string[]
  failedRequiredSecrets: { name: string; error?: string }[]
  timedOut: boolean
  mcpServers: Record<string, FloorMcpServerEntry>
  disabledSkills: Record<string, boolean>
  instructionsPath: string | null
  primaryMemberRepoIds: string[]
}

const EMPTY_CONTEXT: ResolvedFloorRuntimeContext = {
  project: null,
  env: {},
  missingRequiredSecrets: [],
  failedRequiredSecrets: [],
  timedOut: false,
  mcpServers: {},
  disabledSkills: {},
  instructionsPath: null,
  primaryMemberRepoIds: []
}

function findFloor(
  store: FloorRuntimeContextStore,
  args: { projectId?: string; repoId?: string }
): Floor | null {
  if (args.projectId) {
    return store.getProjects().find((entry) => entry.id === args.projectId) ?? null
  }
  if (!args.repoId) {
    return null
  }
  const setup = store.getProjectHostSetups().find((entry) => entry.repoId === args.repoId)
  if (!setup) {
    return null
  }
  return store.getProjects().find((entry) => entry.id === setup.projectId) ?? null
}

function resolvePrimaryMemberRepoIds(store: FloorRuntimeContextStore, floor: Floor): string[] {
  const repoIds: string[] = []
  const seen = new Set<string>()
  const add = (id: string | undefined) => {
    if (id && !seen.has(id)) {
      seen.add(id)
      repoIds.push(id)
    }
  }
  for (const member of floor.members ?? []) {
    add(member.repoId)
  }
  if (repoIds.length === 0) {
    for (const setup of store.getProjectHostSetups()) {
      if (setup.projectId === floor.id) {
        add(setup.repoId)
      }
    }
  }
  return repoIds
}

async function readLocalOrcaYamlSecrets(
  store: FloorRuntimeContextStore,
  repoId: string | undefined
): Promise<FloorSecretDeclaration[] | undefined> {
  if (!repoId) {
    return undefined
  }
  const repo = store.getRepo(repoId)
  if (!repo?.path || getRepoRoutingConnectionId(repo)) {
    return undefined
  }
  try {
    const raw = await fs.readFile(path.join(repo.path, 'orca.yaml'), 'utf8')
    return parseOrcaYaml(raw)?.secrets
  } catch {
    return undefined
  }
}

function filterDeclarationsForPrincipal(
  declarations: readonly FloorSecretDeclaration[],
  principal: FloorRuntimePrincipal
): FloorSecretDeclaration[] {
  if (principal.kind !== 'bot') {
    return [...declarations]
  }
  if (!principal.isOwnerTurn) {
    return []
  }
  const grants = new Set((principal.secretGrants ?? []).map((name) => name.trim()).filter(Boolean))
  if (grants.size === 0) {
    return []
  }
  return declarations
    .filter((decl) => grants.has(decl.name))
    .map((decl) => ({ ...decl, required: true }))
}

async function resolveWithOptionalTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number | undefined
): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  if (!timeoutMs || timeoutMs <= 0) {
    return { timedOut: false, value: await promise }
  }
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      promise.then((value) => ({ timedOut: false as const, value })),
      new Promise<{ timedOut: true }>((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true }), timeoutMs)
        timer.unref?.()
      })
    ])
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
}

export function mergeFloorEnvDefaults(
  floorEnv: Record<string, string>,
  spawnOptions: { env?: Record<string, string> },
  processEnv?: Record<string, string | undefined>
): void {
  if (Object.keys(floorEnv).length === 0) {
    return
  }
  spawnOptions.env = { ...floorEnv, ...spawnOptions.env }
  if (!processEnv) {
    return
  }
  for (const [key, value] of Object.entries(floorEnv)) {
    if (!(key in processEnv)) {
      processEnv[key] = value
    }
  }
}

export async function resolveFloorRuntimeContext(
  args: ResolveFloorRuntimeContextArgs
): Promise<ResolvedFloorRuntimeContext> {
  if (!args.store || (!args.projectId && !args.repoId)) {
    return EMPTY_CONTEXT
  }
  const floor = findFloor(args.store, args)
  if (!floor) {
    return EMPTY_CONTEXT
  }

  const primaryMemberRepoIds = resolvePrimaryMemberRepoIds(args.store, floor)
  const yamlRepoId = args.repoId ?? primaryMemberRepoIds[0]
  const yamlSecrets = await readLocalOrcaYamlSecrets(args.store, yamlRepoId)
  const mergedDeclarations = mergeSecretDeclarations(floor.config?.secretDeclarations, yamlSecrets)
  const effectiveDeclarations = filterDeclarationsForPrincipal(mergedDeclarations, args.principal)

  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(floor.config?.envVars ?? {})) {
    if (isAllowedFloorSecretEnvName(key)) {
      env[key] = value
    }
  }

  const baseResult = {
    project: floor,
    mcpServers: { ...floor.config?.mcpServers },
    disabledSkills: { ...floor.config?.disabledSkills },
    instructionsPath: floor.config?.instructionsPath ?? null,
    primaryMemberRepoIds
  }

  if (effectiveDeclarations.length === 0) {
    return {
      ...baseResult,
      env,
      missingRequiredSecrets: [],
      failedRequiredSecrets: [],
      timedOut: false
    }
  }

  const stage = args.stage ?? 'runtime'
  const resolveFn =
    args.resolveSecrets ?? ((params) => getHostFloorSecretBindingStore().resolveEnv(params))

  const settled = await resolveWithOptionalTimeout(
    resolveFn({
      projectId: floor.id,
      declarations: effectiveDeclarations,
      connectors: floor.config?.secretConnectors,
      stage
    }),
    args.timeoutMs
  )

  if (settled.timedOut) {
    console.warn('[project-runtime-context] secret resolution timed out', {
      projectId: floor.id,
      principal: args.principal.kind,
      timeoutMs: args.timeoutMs
    })
    return {
      ...baseResult,
      env,
      missingRequiredSecrets: [],
      failedRequiredSecrets: [],
      timedOut: true
    }
  }

  const result = settled.value
  for (const [key, value] of Object.entries(result.resolvedEnv)) {
    if (isAllowedFloorSecretEnvName(key)) {
      env[key] = value
    }
  }

  const missingRequiredSecrets: string[] = []
  const failedRequiredSecrets: { name: string; error?: string }[] = []
  for (const entry of result.entries) {
    if (!entry.required) {
      continue
    }
    if (entry.status === 'missing-binding') {
      missingRequiredSecrets.push(entry.name)
    } else if (entry.status === 'resolution-failed' || entry.status === 'ref-rejected') {
      failedRequiredSecrets.push({ name: entry.name, error: entry.error })
    }
  }

  if (missingRequiredSecrets.length > 0 || failedRequiredSecrets.length > 0) {
    console.warn('[project-runtime-context] unresolved required secrets', {
      projectId: floor.id,
      principal: args.principal.kind,
      missingRequiredSecrets,
      failedRequiredSecrets: failedRequiredSecrets.map((item) => item.name)
    })
  }

  return {
    ...baseResult,
    env,
    missingRequiredSecrets,
    failedRequiredSecrets,
    timedOut: false
  }
}
