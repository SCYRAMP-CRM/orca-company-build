import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Automation } from '../../../shared/automations/automation-definition'
import type { AutomationRun } from '../../../shared/automations/history/automation-run'
import type { BotRosterEntry } from '../../../shared/bot-roster'
import { AutomationUpdateFields } from '../../../shared/rpc-contract/automations/automation-params'
import {
  automationJson,
  type AutomationListPayload,
  type AutomationShowPayload
} from '../../automations/automation-format'
import { resolveAutomationDestination } from '../../automations/automation-destination'
import { assertAutomationFieldsSupported } from '../../automations/automation-host-support'
import { assertAutomationSetupMode } from '../../automations/automation-setup-flag'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { readControlText } from './scoped-files'
import { registerAutomationConvenienceTools } from './automation-convenience-tools'
import { automationRpc } from './automation-rpc'
import { localChat, type ControlCaller, requireLocalChat } from './control-caller'
import { readOnly, toolResult, write } from './result'
import {
  automationFields,
  checkBotScope,
  registerCreateAutomationTool,
  rpcTarget
} from './automation-create-tool'

const text = z.string().trim().min(1)
const id = text.describe('Exact automation ID from list_automations')
export function registerAutomationTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  const call = automationRpc(client, caller)

  async function callerBotId() {
    if (caller.principal === 'owner') {
      return undefined
    }
    const { result } = await client.call<{ bots: BotRosterEntry[] }>('bots.roster', {
      callerSessionId: requireLocalChat(caller, client),
      allComputers: false,
      withoutChats: true
    })
    const self = result.bots.find((bot) => bot.self && !bot.server)
    if (!self) {
      throw new RuntimeClientError(
        'permission_denied',
        'The Orca host could not resolve the calling bot.'
      )
    }
    return self.id
  }

  async function show(automationId: string) {
    const allowed = await callerBotId()
    const { result } = await call<AutomationShowPayload>('automation.show', {
      id: automationId
    })
    checkBotScope(result.automation.bot?.botId, allowed)
    return result
  }

  server.registerTool(
    'list_automations',
    {
      description: 'List automations on this Orca. A bot caller sees its own automations.',
      inputSchema: z.strictObject({ botId: text.optional() }),
      annotations: readOnly
    },
    ({ botId }) =>
      toolResult(async () => {
        const allowed = await callerBotId()
        if (botId) {
          checkBotScope(botId, allowed)
        }
        const { result } = await call<AutomationListPayload>('automation.list')
        const scope = allowed ?? botId
        const automations = (
          scope
            ? result.automations.filter((entry) => entry.bot?.botId === scope)
            : result.automations
        ).map(automationJson)
        const ids = new Set(automations.map((entry) => entry.id))
        return {
          automations,
          items: result.items?.filter((entry) => ids.has(entry.automationId)),
          firedWaits: result.firedWaits?.filter((entry) => ids.has(entry))
        }
      })
  )

  server.registerTool(
    'show_automation',
    {
      description: 'Read one saved automation, its destination and its trigger settings.',
      inputSchema: z.strictObject({ id }),
      annotations: readOnly
    },
    ({ id: automationId }) =>
      toolResult(async () => {
        const { automation, owner } = await show(automationId)
        return { automation: automationJson(automation), owner }
      })
  )

  registerCreateAutomationTool(server, client, caller, callerBotId)
  registerAutomationConvenienceTools(server, client, caller, callerBotId)

  server.registerTool(
    'update_automation',
    {
      description:
        'Update one automation using the owner metadata read from Orca. Omitted settings keep their existing values.',
      inputSchema: z.strictObject({ id, ...automationFields }),
      annotations: { ...write, idempotentHint: true }
    },
    ({
      id: automationId,
      schedule: timing,
      projectId,
      workspaceId: selectedWorkspace,
      promptFile,
      ...changes
    }) =>
      toolResult(async () => {
        const current = await show(automationId)
        const selection = rpcTarget({ projectId, workspaceId: selectedWorkspace })
        if (
          current.automation.bot &&
          (selection.repo || selection.workspace || changes.workspaceMode || changes.setupDecision)
        ) {
          throw new RuntimeClientError(
            'invalid_argument',
            'A bot automation keeps the bot’s workspace.'
          )
        }
        assertAutomationSetupMode(
          changes.setupDecision,
          changes.workspaceMode ??
            (selection.workspace ? 'existing' : current.automation.workspaceMode)
        )
        if (promptFile && changes.prompt) {
          throw new RuntimeClientError(
            'invalid_argument',
            'Choose a prompt or a workspace prompt file.'
          )
        }
        const prompt = promptFile
          ? await readControlText(client, caller, promptFile)
          : changes.prompt
        const parsed = AutomationUpdateFields.safeParse({
          ...changes,
          prompt,
          ...selection,
          ...timing,
          timezoneExplicit: changes.timezone ? true : undefined
        })
        if (!parsed.success) {
          throw new RuntimeClientError(
            'invalid_argument',
            parsed.error.issues[0]?.message ?? 'Invalid automation settings.'
          )
        }
        await assertAutomationFieldsSupported(client, changes)
        const destination = await resolveAutomationDestination(client, selection)
        const { result } = await call<{ automation: Automation }>('automation.update', {
          id: automationId,
          updates: parsed.data,
          expectedOwner: current.owner,
          destination,
          expectedWorkspaceMode:
            changes.setupDecision && !changes.workspaceMode ? 'new_per_run' : undefined,
          ...localChat(caller, client)
        })
        return { automation: automationJson(result.automation) }
      })
  )

  server.registerTool(
    'list_automation_runs',
    {
      description:
        'Read a page of run history for an automation. Pass a run ID to read one full run.',
      inputSchema: z.strictObject({
        id,
        runId: text.optional(),
        limit: z.number().int().positive().max(100).optional(),
        cursor: text.optional()
      }),
      annotations: readOnly
    },
    ({ id: automationId, runId, limit, cursor }) =>
      toolResult(async () => {
        const { owner } = await show(automationId)
        return (
          await call<{ run?: AutomationRun; runs?: AutomationRun[] }>('automation.runs', {
            automationId,
            runId,
            limit: runId ? undefined : (limit ?? 20),
            cursor,
            expectedOwner: owner,
            preview: !runId
          })
        ).result
      })
  )

  for (const [tool, method, description] of [
    ['run_automation', 'automation.runNow', 'Run a saved automation once now.'],
    ['remove_automation', 'automation.delete', 'Remove a saved automation and its run history.']
  ] as const) {
    server.registerTool(
      tool,
      {
        description,
        inputSchema: z.strictObject({ id }),
        annotations: { ...write, destructiveHint: tool === 'remove_automation' }
      },
      ({ id: automationId }) =>
        toolResult(async () => {
          const { owner } = await show(automationId)
          return (await call(method, { id: automationId, expectedOwner: owner })).result
        })
    )
  }

  server.registerTool(
    'cancel_automation_run',
    {
      description: 'Cancel the specified running attempt of a saved automation.',
      inputSchema: z.strictObject({ id, runId: text }),
      annotations: { ...write, destructiveHint: true }
    },
    ({ id: automationId, runId }) =>
      toolResult(async () => {
        const { owner } = await show(automationId)
        return (
          await call<{ run: AutomationRun }>('automation.cancelRun', {
            automationId,
            runId,
            expectedOwner: owner
          })
        ).result
      })
  )
}
