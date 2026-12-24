// `find_orca_commands` and `run_orca_command`: the CLI's own parser and handler, run in this
// server over its admitted connection, so no process starts and every option behaves the same.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  findCommandSpec,
  normalizeCommandPositionals,
  parseArgs,
  validateCommandAndFlags
} from '../../arguments/args'
import { dispatch } from '../../dispatch/dispatch'
import { refuseConflictingSessionCallerFlags } from '../../orchestration/identity/session-caller-flags'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { COMMAND_SPECS } from '../../specs'
import { bridgedCommandSpecs, commandKey } from './command-bridge-catalog'
import { captureCommandOutput } from './command-output-capture'
import { readControlCaller, requireUserCaller } from './control-caller'
import { readOnly, toolResult } from './result'

const FIND_LIMIT = 20
/** These send the command to another computer, past this connection's admission. */
const REMOTE_FLAGS = ['pairing-code', 'environment', 'on', 'on-client']

function parseBridged(argv: string[]) {
  const paths = COMMAND_SPECS.map((spec) => spec.path)
  const parsed = normalizeCommandPositionals(COMMAND_SPECS, parseArgs(argv, paths, COMMAND_SPECS))
  validateCommandAndFlags(COMMAND_SPECS, parsed)
  const spec = findCommandSpec(COMMAND_SPECS, parsed.commandPath)
  const bridged = new Set(bridgedCommandSpecs().map(commandKey))
  if (!spec || !bridged.has(commandKey(spec))) {
    throw new RuntimeClientError(
      'invalid_argument',
      'This command is not run here. Use the typed tool for it, or find_orca_commands.'
    )
  }
  const host = parsed.flags.get('host')
  if (
    REMOTE_FLAGS.some((flag) => parsed.flags.has(flag)) ||
    (typeof host === 'string' && host !== 'local' && !host.startsWith('ssh:'))
  ) {
    throw new RuntimeClientError('invalid_argument', 'Only this Orca computer can be targeted.')
  }
  // Stdin is the protocol stream here.
  if ([...parsed.flags.values()].includes('-')) {
    throw new RuntimeClientError('invalid_argument', 'Pass the value itself, not - for stdin.')
  }
  refuseConflictingSessionCallerFlags(spec, parsed.flags)
  return parsed
}

function commandAnswer(output: string, failed: boolean): unknown {
  let answer: unknown = output.trim()
  try {
    const parsed = JSON.parse(output) as { result?: unknown }
    answer = parsed.result ?? parsed
  } catch {
    // Some commands print text even when JSON is asked for.
  }
  if (failed) {
    throw new RuntimeClientError(
      'command_failed',
      typeof answer === 'string' ? answer : JSON.stringify(answer)
    )
  }
  return answer
}

/** Parses, checks and runs one bridged command; the caller has been checked. */
export async function runBridgedCommand(client: RuntimeClient, argv: string[]): Promise<unknown> {
  const parsed = parseBridged(argv)
  parsed.flags.set('json', true)
  const { output, failed } = await captureCommandOutput(() =>
    dispatch(parsed.commandPath, {
      flags: parsed.flags,
      client,
      cwd: process.cwd(),
      json: true,
      rawArgs: argv
    })
  )
  return commandAnswer(output, failed)
}

export function registerCommandBridgeTools(server: McpServer, client: RuntimeClient): void {
  const caller = readControlCaller('owner')

  server.registerTool(
    'find_orca_commands',
    {
      description:
        'Search the Orca commands that have no dedicated tool (browser, desktop, emulator, plugins, webhooks, files, cleanup and more). Returns usage and notes for run_orca_command.',
      inputSchema: z.strictObject({
        query: z.string().trim().min(1).describe('Words from the command or what it does')
      }),
      annotations: readOnly
    },
    ({ query }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const words = query.toLowerCase().split(/\s+/)
        const matches = bridgedCommandSpecs().filter((spec) => {
          const text = `${commandKey(spec)} ${spec.summary}`.toLowerCase()
          return words.every((word) => text.includes(word))
        })
        return {
          commands: matches.slice(0, FIND_LIMIT).map((spec) => ({
            command: commandKey(spec),
            summary: spec.summary,
            usage: spec.usage,
            ...(spec.notes?.length ? { notes: spec.notes } : {})
          })),
          total: matches.length
        }
      })
  )

  server.registerTool(
    'run_orca_command',
    {
      description:
        'Run one Orca command found with find_orca_commands. Pass each word, flag and value as its own item, for example ["click","--element","@e3"].',
      inputSchema: z.strictObject({ argv: z.array(z.string()).min(1).max(100) }),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
    },
    ({ argv }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        return runBridgedCommand(client, argv)
      })
  )
}
