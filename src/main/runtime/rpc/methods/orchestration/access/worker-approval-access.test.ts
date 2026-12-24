import { describe, expect, it } from 'vitest'
import type { RpcContext } from '../../../core'
import type { RpcCallerIdentity } from '../../../callers/rpc-caller-identity'
import {
  parseOrcaSessionAddress,
  formatOrcaSessionAddress
} from '../../../../../../shared/agent-session/identity/orca-session-address'
import { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import { workerApprovalAccess } from './worker-approval-access'

const PERSON_CLIENT = ['orchestration.person-approvals.v1']

const allow = (
  caller: RpcCallerIdentity,
  clientCapabilities: readonly string[] = PERSON_CLIENT,
  orchestrationCaller?: RpcContext['orchestrationCaller'],
  clientKind: RpcContext['clientKind'] = 'runtime',
  reason?: string
) =>
  workerApprovalAccess({
    params: { dispatch: 'ctx_1', prompt: 'apr_1', decision: 'allow', reason },
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the rule reads only these fields.
    ctx: {
      caller,
      clientCapabilities,
      clientKind,
      orchestrationCaller,
      runtime: { coordinatorApprovalsEnabled: () => false }
    } as unknown as RpcContext,
    caller: undefined
  })

describe('worker approval access', () => {
  it('lets a person on a paired window or phone allow a worker prompt', () => {
    expect(allow({ kind: 'paired-device', deviceId: 'laptop-1' })).toEqual({
      answeredBy: 'person',
      reason: null
    })
    // A phone app that predates the window's claim is still the person.
    expect(allow({ kind: 'paired-device', deviceId: 'phone-1' }, [], undefined, 'mobile')).toEqual({
      answeredBy: 'person',
      reason: null
    })
  })

  it("refuses an agent's allow that arrives over a pairing", () => {
    expect(() => allow({ kind: 'paired-device', deviceId: 'laptop-1', agent: true })).toThrow(
      /Only a person can allow apr_1/
    )
    // An orca CLI from before the agent flag declares nothing.
    expect(() => allow({ kind: 'paired-device', deviceId: 'laptop-1' }, [])).toThrow(
      /Only a person can allow apr_1/
    )
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only `kind` is read.
    const peer = { kind: 'peer' } as unknown as RpcContext['orchestrationCaller']
    expect(() =>
      allow({ kind: 'paired-device', deviceId: 'laptop-1' }, PERSON_CLIENT, peer)
    ).toThrow(/Only a person can allow apr_1/)
  })

  it('honors a paired runtime coordinator-approvals flag with a reason', () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only `kind` and `coordinatorApprovalsEnabled` are read.
    const peerWithFlag = {
      kind: 'peer',
      coordinatorApprovalsEnabled: true
    } as unknown as RpcContext['orchestrationCaller']
    expect(
      allow(
        { kind: 'paired-device', deviceId: 'laptop-1' },
        PERSON_CLIENT,
        peerWithFlag,
        'runtime',
        'Matches plan.'
      )
    ).toEqual({ answeredBy: 'coordinator', reason: 'Matches plan.' })
    // Still requires a reason and a non-agent paired runtime transport.
    expect(() =>
      allow({ kind: 'paired-device', deviceId: 'laptop-1' }, PERSON_CLIENT, peerWithFlag)
    ).toThrow(/Only a person can allow apr_1/)
    expect(() =>
      allow(
        { kind: 'paired-device', deviceId: 'laptop-1', agent: true },
        PERSON_CLIENT,
        peerWithFlag,
        'runtime',
        'Spoofed.'
      )
    ).toThrow(/Only a person can allow apr_1/)
  })
})

it('allows scoped coordinator approvals only while that session owns the Run and its setting permits allow', () => {
  const db = new OrchestrationDb(':memory:')
  const owner = parseOrcaSessionAddress('orca_session_id:11111111-1111-4111-8111-111111111111')
  const outsider = parseOrcaSessionAddress('orca_session_id:22222222-2222-4222-8222-222222222222')
  if (!owner || !outsider) {
    throw new Error('Invalid fixture session')
  }
  try {
    const run = db.createRun({
      objective: 'Approval fixture',
      coordinatorHandle: 'term_owner',
      coordinatorPaneKey: null,
      coordinatorOrcaSessionId: owner
    })
    const task = db.createTask({ runId: run.id, spec: 'Test scoped approval' })
    const dispatch = db.createDispatchContext({
      taskId: task.id,
      assigneeHandle: 'term_worker',
      creator: { kind: 'session', orcaSessionId: owner },
      maxDepth: 4
    })
    let enabled = true
    const access = (sessionId: typeof owner) => {
      const address = formatOrcaSessionAddress(sessionId)
      return workerApprovalAccess({
        params: {
          dispatch: dispatch.id,
          prompt: 'apr_fixture',
          decision: 'allow',
          reason: 'Authorized',
          requireCoordinator: true
        },
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Access uses the real Run database and the caller's injected session identity.
        ctx: {
          runtime: { getOrchestrationDb: () => db, coordinatorApprovalsEnabled: () => enabled },
          caller: { kind: 'local-cli' },
          orchestrationCaller: {
            address,
            terminalHandle: null,
            orcaSessionId: sessionId,
            sessionId,
            paneKey: null,
            workspaceId: 'fixture'
          }
        } as unknown as RpcContext,
        caller: address
      })
    }
    expect(access(owner)).toEqual({ answeredBy: 'coordinator', reason: 'Authorized' })
    expect(() => access(outsider)).toThrow()
    enabled = false
    expect(() => access(owner)).toThrow(/Only a person can allow/)
  } finally {
    db.close()
  }
})
