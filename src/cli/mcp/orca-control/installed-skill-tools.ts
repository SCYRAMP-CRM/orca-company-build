import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  BundledSkillExecuteRequestSchema,
  BundledSkillPlanRequestSchema,
  type BundledSkillPlan,
  type BundledSkillInstallResult
} from '../../../shared/skills/bundled/bundled-skill-plan'
import { BUNDLED_ORCA_SKILL_CAPABILITY } from '../../../shared/skills/capabilities/skill-install-capability'
import { summarizeBundledSkillPlan } from '../../../shared/skills/bundled/bundled-skill-summary'
import type { SkillDiscoveryResult } from '../../../shared/skills/discovery/skills'
import {
  AgentSkillShareRequestSchema,
  type AgentSkillShareOperation
} from '../../../shared/skills/sharing/agent-skill-sharing-contract'
import { AGENT_SKILL_SHARING_DISABLED_CODE } from '../../../shared/skills/sharing/agent-skill-sharing-gate'
import { selectDiscoveredSkills } from '../../../shared/skills/sharing/agent-skill-selection'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import {
  accountOperationValue,
  confirmAccountAction,
  requireLocalOwner
} from './account-publication'
import { callAppRuntime, readAppRuntimeStatus } from './app-runtime'
import { readControlCaller } from './control-caller'
import { confirmOrcaAction } from './human-decision'
import { readOnly, toolResult, write } from './result'
import { callerWorkspaceRoot } from './scoped-files'

const skillError =
  'The skill operation failed. Check the active workspace and Settings > Share Skills.'
const shareInput = AgentSkillShareRequestSchema.omit({ target: true, expectedAccount: true })

async function discoverSkills(client: RuntimeClient) {
  requireLocalOwner(client)
  const cwd = await callerWorkspaceRoot(client, readControlCaller('owner'))
  const { result } = await callAppRuntime<SkillDiscoveryResult>(
    client,
    'skills.discover',
    skillError,
    { cwd }
  )
  return { skills: result.skills.filter((skill) => skill.installed), cwd }
}

async function bundledSkillHost(client: RuntimeClient) {
  requireLocalOwner(client)
  const status = await readAppRuntimeStatus(client)
  if (!status.result.capabilities?.includes(BUNDLED_ORCA_SKILL_CAPABILITY)) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'This Orca host cannot manage bundled skills.'
    )
  }
  return status._meta.runtimeId
}

export function registerInstalledSkillTools(server: McpServer, client: RuntimeClient): void {
  server.registerTool(
    'list_installed_skills',
    {
      description: 'List skills installed on this host and visible from the current workspace.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        const { skills } = await discoverSkills(client)
        return {
          skills: skills.map(({ id, name, description, providers, sourceKind, sourceLabel }) => ({
            id,
            name,
            description,
            providers,
            sourceKind,
            sourceLabel
          }))
        }
      })
  )

  server.registerTool(
    'share_installed_skills',
    {
      description:
        'Publish the exact skills chosen by the owner as an unlisted bundle. Use discovered IDs or unique names.',
      inputSchema: shareInput,
      annotations: { ...write, openWorldHint: true }
    },
    ({ skillSelectors, bundleName, releaseNotes }, { signal }) =>
      toolResult(async () => {
        requireLocalOwner(client)
        const { result } = await callAppRuntime<{
          settings?: { agentSkillSharingEnabled?: boolean }
        }>(client, 'settings.get', skillError)
        if (result.settings?.agentSkillSharingEnabled !== true) {
          throw new RuntimeClientError(
            AGENT_SKILL_SHARING_DISABLED_CODE,
            'Agent publishing is disabled in Settings > Share Skills.'
          )
        }
        const { skills, cwd } = await discoverSkills(client)
        let selected
        try {
          selected = selectDiscoveredSkills(skills, skillSelectors)
        } catch {
          throw new RuntimeClientError(
            'invalid_argument',
            'Select exact IDs or unique names from list_installed_skills.'
          )
        }
        const { expectedAccount, ...options } = await confirmAccountAction(
          server,
          client,
          `Publish the installed skill folders ${selected.map((skill) => skill.directoryPath).join(', ')} as the unlisted bundle ${bundleName}`,
          signal
        )
        const reply = await callAppRuntime<AgentSkillShareOperation>(
          client,
          'skills.share',
          skillError,
          {
            skillSelectors: selected.map((skill) => skill.id),
            bundleName,
            releaseNotes,
            target: { cwd },
            expectedAccount
          },
          { ...options, timeoutMs: 10 * 60_000 }
        )
        const { share, version, selectedSkills } = accountOperationValue(reply.result)
        return {
          url: share.url,
          shareId: share.id,
          packageId: version.packageId,
          versionId: version.versionId,
          skills: selectedSkills
        }
      })
  )

  server.registerTool(
    'plan_bundled_skills',
    {
      description:
        'Preview installation of exact bundled skill names or updates to installed bundled skills on the host.',
      inputSchema: BundledSkillPlanRequestSchema.omit({ force: true }),
      annotations: readOnly
    },
    (request) =>
      toolResult(async () => {
        const runtimeId = await bundledSkillHost(client)
        const { result } = await callAppRuntime<BundledSkillPlan>(
          client,
          'skills.planBundledOrca',
          skillError,
          request,
          { preflightRuntimeId: runtimeId }
        )
        return { request, planDigest: result.planDigest, ...summarizeBundledSkillPlan(result) }
      })
  )

  server.registerTool(
    'apply_bundled_skills',
    {
      description:
        'Apply a reviewed bundled skill plan from plan_bundled_skills. The host checks that the plan still matches disk.',
      inputSchema: BundledSkillExecuteRequestSchema.extend({
        request: BundledSkillPlanRequestSchema.omit({ force: true })
      }),
      annotations: write
    },
    (input, { signal }) =>
      toolResult(async () => {
        const runtimeId = await bundledSkillHost(client)
        const { result: plan } = await callAppRuntime<BundledSkillPlan>(
          client,
          'skills.planBundledOrca',
          skillError,
          input.request,
          { preflightRuntimeId: runtimeId }
        )
        if (plan.planDigest !== input.planDigest) {
          throw new RuntimeClientError(
            'stale_plan',
            'The bundled skills plan changed. Read a fresh plan.'
          )
        }
        const changes = plan.skills.filter((skill) =>
          skill.ops.some(
            (op) =>
              (op.kind !== 'keep' && op.kind !== 'leave') ||
              op.cleanup.length > 0 ||
              Boolean(op.previous?.length)
          )
        )
        if (changes.length === 0) {
          return { applied: false, reason: 'The plan has no changes.' }
        }
        await confirmOrcaAction(
          server,
          `Apply the reviewed bundled skill plan for ${changes.map(({ name }) => name).join(', ')}?`,
          signal
        )
        const { result } = await callAppRuntime<BundledSkillInstallResult>(
          client,
          'skills.executeBundledOrca',
          skillError,
          input,
          { preflightRuntimeId: runtimeId, signal }
        )
        return result
      })
  )
}
