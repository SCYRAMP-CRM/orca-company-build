import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Automation } from '../../../shared/automations/automation-definition'
import {
  EVENT_ONLY_SCHEDULE,
  THREAD_REPLIES_UNSUPPORTED
} from '../../../shared/automation-event-triggers'
import { botEventTriggerRefusal } from '../../../shared/bot-event-sources'
import { botAutomationSetup } from '../../../shared/bots/bot-agent-setup'
import {
  AutomationEventTriggers,
  AutomationOnceParam
} from '../../../shared/rpc-contract/automation-bot-params'
import {
  AutomationCreate,
  TuiAgent
} from '../../../shared/rpc-contract/automations/automation-params'
import { automationJson } from '../../automations/automation-format'
import { automationItemFlag, linkAutomationToItem } from '../../automations/automation-item-link'
import { routeAutomationCreate } from '../../automations/automation-destination'
import { assertAutomationFieldsSupported } from '../../automations/automation-host-support'
import { assertAutomationSetupMode } from '../../automations/automation-setup-flag'
import { readControlText } from './scoped-files'
import { findBot } from '../../bots/bot'
import { defaultBotAutomationResultsTo } from '../../automations/automation-bot-create'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { automationRpc } from './automation-rpc'
import { localChat, type ControlCaller } from './control-caller'
import { toolResult, workspaceId, write } from './result'

const text = z.string().trim().min(1)

const schedule = z.strictObject({
  rrule: text.describe('Recurrence rule, for example FREQ=DAILY;INTERVAL=1'),
  dtstart: z.number().int().positive().describe('First run as Unix epoch milliseconds')
})
const target = z
  .strictObject({
    botId: text.describe('Bot ID from list_bots'),
    runsIn: z
      .enum(['chat', 'new'])
      .optional()
      .describe('Run in a bot chat or create a new one per run'),
    chatId: text.optional().describe('Existing bot chat ID if explicitly targeting a chat'),
    resultsTo: z
      .union([
        z.enum(['chat', 'none', 'thread']),
        z.strictObject({ channel: text }),
        z.strictObject({ linearIssue: text })
      ])
      .optional()
  })
  .refine(
    ({ runsIn, chatId }) => !(chatId && runsIn === 'new'),
    'A chat ID requires an existing chat'
  )
export const automationFields = {
  name: text.optional(),
  prompt: text.optional(),
  promptFile: text.max(4096).optional().describe('Prompt text in a file in the calling workspace'),
  projectId: text.optional(),
  workspaceId: workspaceId.optional(),
  workspaceMode: z.enum(['existing', 'new_per_run']).optional(),
  baseBranch: text.optional(),
  setupDecision: z.enum(['run', 'skip']).optional(),
  reuseSession: z.boolean().optional(),
  enabled: z.boolean().optional(),
  timezone: text.optional().describe('IANA time zone'),
  missedRunGraceMinutes: z.number().int().positive().optional(),
  schedule: schedule.optional(),
  on: AutomationEventTriggers,
  once: AutomationOnceParam
}

export function rpcTarget({
  projectId,
  workspaceId: selectedWorkspace
}: {
  projectId?: string
  workspaceId?: string
}) {
  if (projectId && selectedWorkspace) {
    throw new RuntimeClientError('invalid_argument', 'Select either a workspace or a project.')
  }
  return {
    repo: projectId ? `id:${projectId}` : undefined,
    workspace: selectedWorkspace ? `id:${selectedWorkspace}` : undefined
  }
}

export function checkBotScope(actual: string | undefined, allowed: string | undefined) {
  if (allowed && allowed !== actual) {
    throw new RuntimeClientError(
      'permission_denied',
      'This automation is outside the calling bot’s scope.'
    )
  }
}

const createAutomationInput = z
  .strictObject({
    ...automationFields,
    name: text,
    agentId: TuiAgent.optional(),
    bot: target.optional(),
    item: text.optional().describe('Open item of this bot to link to the automation')
  })
  .refine(
    ({ prompt, promptFile }) => Boolean(prompt) !== Boolean(promptFile),
    'Choose a prompt or a workspace prompt file.'
  )

export async function createControlAutomation(
  client: RuntimeClient,
  caller: ControlCaller,
  callerBotId: () => Promise<string | undefined>,
  {
    schedule: timing,
    bot: requestedBot,
    item,
    agentId,
    projectId,
    workspaceId: selectedWorkspace,
    promptFile,
    ...args
  }: z.output<typeof createAutomationInput>
) {
  const selection = rpcTarget({ projectId, workspaceId: selectedWorkspace })
  checkBotScope(requestedBot?.botId, await callerBotId())
  if (
    requestedBot &&
    (selection.repo ||
      selection.workspace ||
      agentId ||
      args.baseBranch ||
      args.workspaceMode === 'new_per_run')
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      'A bot automation uses the selected bot’s workspace.'
    )
  }
  if (
    !requestedBot &&
    (!(selection.repo || selection.workspace) || !agentId || args.on?.length || args.once || item)
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Workspace automations need an explicit project or workspace, an agent, and a schedule. Bot events, waits and item links need a bot target.'
    )
  }
  if ((timing && args.on?.length) || (!timing && !args.on?.length && !args.once?.by)) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Choose a schedule, bot event rules, or a deadline-only bot wait.'
    )
  }
  const configuredBot = requestedBot ? await findBot(client, requestedBot.botId) : undefined
  const runsIn = requestedBot?.runsIn ?? (requestedBot?.chatId || args.once ? 'chat' : 'new')
  if (requestedBot?.resultsTo === 'thread' && !configuredBot?.threadReplies) {
    throw new RuntimeClientError('invalid_argument', THREAD_REPLIES_UNSUPPORTED)
  }
  const bot =
    requestedBot && configuredBot
      ? {
          botId: configuredBot.id,
          runsIn,
          chat: requestedBot.chatId ? { sessionId: requestedBot.chatId } : undefined,
          resultsTo:
            requestedBot.resultsTo ??
            (args.once
              ? 'chat'
              : defaultBotAutomationResultsTo(
                  runsIn,
                  args.on,
                  timing ?? EVENT_ONLY_SCHEDULE,
                  configuredBot.threadReplies
                ))
        }
      : undefined
  if (configuredBot) {
    const refusal = botEventTriggerRefusal(configuredBot, args.on ?? [])
    if (refusal) {
      throw new RuntimeClientError('invalid_argument', refusal)
    }
  }
  const workspaceMode =
    args.workspaceMode ?? (bot || selection.workspace ? 'existing' : 'new_per_run')
  assertAutomationSetupMode(args.setupDecision, workspaceMode)
  const prompt = promptFile ? await readControlText(client, caller, promptFile) : args.prompt
  const parsed = AutomationCreate.safeParse({
    ...args,
    prompt,
    ...selection,
    ...(timing ?? EVENT_ONLY_SCHEDULE),
    workspaceMode,
    agentId: bot && configuredBot ? botAutomationSetup(bot, configuredBot).agent : agentId,
    bot,
    timezoneExplicit: args.timezone ? true : undefined,
    runsInDefault: requestedBot && !requestedBot.runsIn && !requestedBot.chatId ? true : undefined,
    ...localChat(caller, client)
  })
  if (!parsed.success) {
    throw new RuntimeClientError(
      'invalid_argument',
      parsed.error.issues[0]?.message ?? 'Invalid automation settings.'
    )
  }
  const linked =
    bot && item ? await automationItemFlag(client, new Map([['item', item]]), bot.botId) : undefined
  const { writer, params } = await routeAutomationCreate(client, selection, parsed.data)
  await assertAutomationFieldsSupported(writer, args)
  const { result } = await automationRpc(writer, caller)<{ automation: Automation }>(
    'automation.create',
    {
      ...params,
      callerSessionId: writer === client ? params.callerSessionId : undefined
    }
  )
  if (linked) {
    await linkAutomationToItem(client, linked, result.automation.id)
  }
  return { automation: automationJson(result.automation) }
}

export function registerCreateAutomationTool(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller,
  callerBotId: () => Promise<string | undefined>
): void {
  server.registerTool(
    'create_automation',
    {
      description:
        'Create an Orca automation with a schedule or bot events and an explicit destination. Use once for a one-shot bot wait.',
      inputSchema: createAutomationInput,
      annotations: write
    },
    (args) => toolResult(() => createControlAutomation(client, caller, callerBotId, args))
  )
}
