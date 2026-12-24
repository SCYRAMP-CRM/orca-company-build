import { createHash } from 'node:crypto'
import type { AgentJournalRenderItem } from '../../../src/shared/agent-session/journal/agent-session-journal-types'
import type { NativeChatMcpIdentity } from '../../../src/shared/native-chat/tools/native-chat-tool-identity'

export type SmokeTurn = {
  phase: 'fresh' | 'seed' | 'resumed'
  marker: string
  projectId: string
  workspaceId: string
  rename: string | null
  platform?: string
  bot?: { id: string; name: string }
  checkOwnerSettings?: true
  items: AgentJournalRenderItem[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function response(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

export function orcaToolName(name: string, identity?: NativeChatMcpIdentity): string | undefined {
  if (identity) {
    return /^orca[-_]control$/.test(identity.server) ? identity.tool : undefined
  }
  return /^mcp__orca[-_]control__(\w+)$/.exec(name)?.[1]
}

export function checkTurn(turn: SmokeTurn) {
  const calls = turn.items.flatMap(({ itemId, body }) =>
    body.kind === 'tool-call' ? [{ itemId, body }] : []
  )
  const shell = calls
    .filter(
      ({ body }) =>
        /^(?:bash|powershell|shell|shell_command|exec_command|terminal)$/i.test(body.name) ||
        (isRecord(body.input) && typeof body.input.command === 'string')
    )
    .map(({ itemId }) => itemId)
  const answered = turn.items.some(
    ({ body }) =>
      body.kind === 'message' &&
      body.role === 'assistant' &&
      body.blocks.some((block) => block.type === 'text' && block.text.trim() === turn.marker)
  )
  const builtIn = calls.flatMap(({ itemId, body }) => {
    const tool = orcaToolName(body.name, body.mcpIdentity)
    return tool
      ? [
          {
            itemId,
            tool,
            state: body.state,
            digest: body.output?.digest,
            data:
              body.state === 'completed' && body.output && !body.output.truncated
                ? response(body.output.head)
                : undefined,
            input: isRecord(body.input) ? body.input : undefined
          }
        ]
      : []
  })
  const bot = turn.bot
  const expected =
    turn.phase === 'seed'
      ? []
      : bot
        ? [
            [
              'list_bots',
              builtIn.some(
                ({ tool, data, input }) =>
                  tool === 'list_bots' &&
                  input?.allComputers === false &&
                  Array.isArray(data?.bots) &&
                  data.bots.some(
                    (row: unknown) => isRecord(row) && row.id === bot.id && row.self === true
                  )
              )
            ],
            [
              'list_bot_work',
              builtIn.some(
                ({ tool, data }) =>
                  tool === 'list_bot_work' &&
                  data?.botName === bot.name &&
                  Array.isArray(data.items)
              )
            ]
          ]
        : [
            [
              'get_runtime_details',
              builtIn.some(
                ({ tool, data }) =>
                  tool === 'get_runtime_details' &&
                  data?.platform === turn.platform &&
                  data?.graphStatus === 'ready' &&
                  Array.isArray(data.capabilities)
              )
            ],
            [
              'list_workspaces',
              builtIn.some(
                ({ tool, data, input }) =>
                  tool === 'list_workspaces' &&
                  input?.projectId === turn.projectId &&
                  Array.isArray(data?.workspaces) &&
                  data.workspaces.some(
                    (row: unknown) => isRecord(row) && row.workspaceId === turn.workspaceId
                  )
              )
            ],
            ...(turn.checkOwnerSettings
              ? [
                  [
                    'get_app_settings',
                    builtIn.some(
                      ({ tool, data }) =>
                        tool === 'get_app_settings' &&
                        isRecord(data?.settings) &&
                        Object.keys(data.settings).length > 0
                    )
                  ]
                ]
              : []),
            ...(turn.rename === null
              ? []
              : [
                  [
                    'rename_workspace',
                    builtIn.some(
                      ({ tool, data }) =>
                        tool === 'rename_workspace' &&
                        data?.workspaceId === turn.workspaceId &&
                        data.name === turn.rename
                    )
                  ]
                ])
          ]
  return {
    answered,
    shell,
    missing: expected.filter(([, passed]) => !passed).map(([tool]) => tool),
    calls: builtIn.map(({ itemId, tool, state, digest }) => ({ itemId, tool, state, digest }))
  }
}

const shellCommand =
  /(?:^|[`"'(]|\b(?:run|invoke|execute|type)\s+)orca(?:-ide|-dev|\.exe)?\s+(?:--help\b|agent-context\b|status\b|open\b|(?:agent|artifacts|automations|bot|browser|calendar|composio|contacts?|docs|drive|environment|gmail|google|host|linear|mcp|orchestration|plugin|project|repo|sheets|skills|slack|terminal|webhooks|worktree)\s+\S+)/i
const launcher = /\bORCA_CLI_COMMAND\b/

export function checkContext(value: string | null) {
  const shellReferences =
    value?.split('\n').flatMap((line, index) => {
      const match = line.match(launcher) ?? line.match(shellCommand)
      return match ? [{ line: index + 1, text: match[0].trim() }] : []
    }) ?? []
  return {
    hasMcpGuidance: /\b(?:orca-control|Orca(?:'s)?\s+MCP)\b/i.test(value ?? ''),
    shellReferences,
    sha256: value === null ? null : createHash('sha256').update(value).digest('hex')
  }
}
