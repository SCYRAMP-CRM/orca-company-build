import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  GOOGLE_SETUP_NEW_APP_RUNTIME_CAPABILITY,
  GOOGLE_SETUP_SCOPED_MCP_RUNTIME_CAPABILITY
} from '../../../shared/google/google-connect-types'
import {
  googleSetupActionsLine,
  googleSetupBlockerLine,
  type GoogleSetupBlocker
} from '../../../shared/google/google-setup-blocker'
import {
  GOOGLE_SETUP_CARDS,
  GOOGLE_SETUP_STEPS,
  currentGoogleSetupStep,
  type GoogleSetupRun
} from '../../../shared/google/google-setup-run'
import { GoogleSetupWrite } from '../../../shared/rpc-contract/google-setup-params'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { botSetupCaller } from './bot-setup-caller'
import { confirmOrcaAction } from './human-decision'
import {
  connectorCall,
  externalWrite,
  reference,
  registerConnectorTool
} from './connector-tool-runtime'
import { readOnly, toolResult } from './result'

type SetupState = {
  run: GoogleSetupRun | null
  blocker?: GoogleSetupBlocker | null
  keyMissing?: boolean
}
type StartRoute = { routed: 'offer' | 'on' | 'server'; message: string }
const setupError = 'Google setup is unavailable in this bot Home. Use the native setup cards.'
const revision = z
  .number()
  .int()
  .nonnegative()
  .describe('Revision from get_google_setup for the exact run being changed')
const [start, step, needUser, set, answer, done, fail] = GoogleSetupWrite.shape.change.options
const allowedChange = z.discriminatedUnion('action', [
  start.omit({ mode: true }).strict(),
  step.strict(),
  needUser.strict(),
  set.omit({ services: true }).strict(),
  answer.strict(),
  done.strict(),
  fail.strict()
])

function projectSetup(result: SetupState | StartRoute) {
  if ('routed' in result) {
    return result
  }
  const { run, blocker, keyMissing } = result
  const connecting = run?.state === 'running' && currentGoogleSetupStep(run) === 'connect'
  return {
    run: run && {
      id: run.id,
      revision: run.revision,
      state: run.state,
      mode: run.mode,
      personStep: run.personStep,
      steps: run.steps,
      answers: run.answers,
      account: run.account,
      accounts: run.accounts,
      kind: run.kind,
      services: run.services,
      projectId: run.projectId,
      browserPageId: run.browserPageId,
      lastError: run.lastError
    },
    waitingOnOwner: blocker
      ? googleSetupBlockerLine(blocker)
      : connecting
        ? 'Sign in on the Connect Google card.'
        : undefined,
    ownerCardButtons: blocker
      ? googleSetupActionsLine(blocker)
      : connecting
        ? 'Sign in to Google'
        : undefined,
    keyMissing
  }
}

export function registerGoogleSetupTools(server: McpServer, client: RuntimeClient): void {
  async function scopedCaller() {
    const caller = botSetupCaller(client)
    const status = await connectorCall<RuntimeStatus>(client, 'status.get')
    if (!status.result.capabilities?.includes(GOOGLE_SETUP_SCOPED_MCP_RUNTIME_CAPABILITY)) {
      throw new RuntimeClientError('incompatible_runtime', setupError)
    }
    return {
      params: { ...caller, requireCallerHome: true as const },
      capabilities: status.result.capabilities,
      runtimeId: status._meta.runtimeId
    }
  }

  async function writeSetup(
    change: z.infer<typeof allowedChange>,
    expectedRevision: number | undefined,
    signal: AbortSignal
  ) {
    const { params, capabilities, runtimeId } = await scopedCaller()
    if (change.action !== 'start' && expectedRevision === undefined) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Read the current Google setup revision first.'
      )
    }
    if (
      change.action === 'start' &&
      change.newApp &&
      !capabilities.includes(GOOGLE_SETUP_NEW_APP_RUNTIME_CAPABILITY)
    ) {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'This host does not support setting up a separate Google app.'
      )
    }
    if (change.action === 'start' && change.newApp) {
      await confirmOrcaAction(server, 'Start setup for a new Google app on this host?', signal)
    }
    if (change.action === 'answer') {
      await confirmOrcaAction(
        server,
        `Record your Google setup answer for ${change.card} as ${change.values.join(', ')}?`,
        signal
      )
    }
    const { result } = await connectorCall<SetupState | StartRoute>(
      client,
      'bots.googleSetup.write',
      { ...params, change, expectedRevision },
      { preflightRuntimeId: runtimeId, signal }
    )
    return projectSetup(result)
  }

  server.registerTool(
    'get_google_setup',
    {
      description: 'Read the current bot Home Google setup, revision and owner card actions.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        const { params, runtimeId } = await scopedCaller()
        const { result } = await connectorCall<SetupState>(
          client,
          'bots.googleSetup.read',
          params,
          { preflightRuntimeId: runtimeId }
        )
        return projectSetup(result)
      })
  )

  registerConnectorTool(
    server,
    'update_google_setup',
    'Advance the current bot Home Google setup with a run revision and native owner cards.',
    z.strictObject({ change: allowedChange, expectedRevision: revision.optional() }),
    ({ change, expectedRevision }, { signal }) => writeSetup(change, expectedRevision, signal),
    externalWrite
  )

  registerConnectorTool(
    server,
    'start_google_setup',
    'Start the owner’s Google setup or show the existing app Connect card. A new app requires human confirmation.',
    z.strictObject({ newApp: z.literal(true).optional() }),
    ({ newApp }, { signal }) =>
      writeSetup(allowedChange.parse({ action: 'start', newApp }), undefined, signal),
    externalWrite
  )

  const register = <T extends z.ZodObject>(
    name: string,
    description: string,
    schema: T,
    action: string
  ) =>
    registerConnectorTool(
      server,
      name,
      description,
      schema.safeExtend({ expectedRevision: revision }),
      ({ expectedRevision, ...fields }, { signal }) =>
        writeSetup(
          allowedChange.parse({ ...fields, action }),
          revision.parse(expectedRevision),
          signal
        ),
      externalWrite
    )

  register(
    'set_google_setup_context',
    'Record the selected account, account kind, project or Orca browser page for this setup.',
    z
      .strictObject({
        account: reference.max(320).optional(),
        accounts: z.array(reference.max(320)).min(1).max(10).optional(),
        kind: z.enum(['work', 'personal']).optional(),
        projectId: reference.max(120).optional(),
        browserPageId: reference.max(200).optional()
      })
      .refine(
        (fields) => Object.values(fields).some((value) => value !== undefined),
        'Provide at least one setup field.'
      ),
    'set'
  )
  register(
    'set_google_setup_step',
    'Record progress for the exact Google setup step after verifying its outcome.',
    z.strictObject({
      step: z.enum(GOOGLE_SETUP_STEPS),
      status: z.enum(['pending', 'active', 'done', 'failed', 'skipped']),
      note: reference.max(500).optional()
    }),
    'step'
  )
  register(
    'request_google_setup_owner_action',
    'Show the owner a card for a setup step they must perform.',
    z.strictObject({ step: z.enum(GOOGLE_SETUP_STEPS), note: reference.max(500) }),
    'need-user'
  )
  register(
    'record_google_setup_answer',
    'Record the owner’s answer to the exact setup card after human confirmation.',
    z.strictObject({
      card: z.enum(GOOGLE_SETUP_CARDS),
      values: z.array(reference.max(320)).min(1).max(20)
    }),
    'answer'
  )
  register(
    'finish_google_setup',
    'Finish setup after owner sign-in and service checks.',
    z.strictObject({}),
    'done'
  )
  register(
    'fail_google_setup',
    'Record the exact blocker that prevents the owner’s setup from continuing.',
    z.strictObject({ error: reference.max(500) }),
    'fail'
  )
}
