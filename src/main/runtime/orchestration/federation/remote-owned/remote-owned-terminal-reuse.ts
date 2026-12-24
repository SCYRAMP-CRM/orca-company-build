import { z } from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import {
  ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY,
  ORCHESTRATION_PAIRED_TERMINAL_REUSE_RUNTIME_CAPABILITY
} from '../../../../../shared/orchestration/orchestration-runtime-capabilities'
import { ORCHESTRATION_CONTRACT_PREFLIGHT_TIMEOUT_MS } from '../../../../../shared/orchestration/orchestration-timing-budgets'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { OrchestrationDb } from '../../db/orchestration-db'
import {
  getRemoteDispatch,
  isRemoteDispatchTerminal
} from '../../db/remote-owned/remote-dispatch-records'
import {
  getOpenRemoteRunLink,
  remoteRunLinkPinMatches,
  remoteServerPin
} from '../../db/remote-owned/remote-run-links'
import { OrchestrationError } from '../../orchestration-error'
import type { OrchestrationWorkerServer } from '../environment-transport'
import type { OrchestrationPartyIdentity } from '../../../../../shared/orchestration/mailbox/orchestration-party-identity'

const runtimeStatus = lazyZodSchema(() =>
  z.object({ runtimeId: z.string().min(1), capabilities: z.array(z.string()) })
)
const noEffects = { effectsApplied: false } as const

export function requirePairedTerminalReuseLink(
  db: OrchestrationDb,
  server: OrchestrationWorkerServer,
  coordinator: OrchestrationPartyIdentity | null,
  runId: string,
  dispatchId: string
) {
  const dispatch = getRemoteDispatch(db, dispatchId)
  if (
    server.sharedHost ||
    !coordinator ||
    !db.getCoordinatedRun(coordinator, runId) ||
    !dispatch ||
    dispatch.run_id !== runId ||
    dispatch.environment_id !== server.environmentId ||
    !isRemoteDispatchTerminal(dispatch)
  ) {
    throw new OrchestrationError(
      'forbidden',
      'Reuse requires a settled worker placed by this coordinator’s Run on that paired server. No effects were applied.',
      noEffects
    )
  }
  const link = getOpenRemoteRunLink(db, dispatch.conversation_id)
  if (!link || link.run_id !== runId || !remoteRunLinkPinMatches(link, remoteServerPin(server))) {
    throw new OrchestrationError(
      'server_pairing_changed',
      'The worker’s original paired Run link is no longer available. No effects were applied.',
      noEffects
    )
  }
  return link
}

export async function verifyPairedTerminalReuseRuntime(
  runtime: Pick<OrcaRuntimeService, 'callOrchestrationWorkerServer'>,
  server: OrchestrationWorkerServer
): Promise<string> {
  const status = runtimeStatus.safeParse(
    await runtime.callOrchestrationWorkerServer(
      server.environmentId,
      'status.get',
      undefined,
      ORCHESTRATION_CONTRACT_PREFLIGHT_TIMEOUT_MS,
      undefined,
      { expectedEnvironmentPairingRevision: server.pairingRevision }
    )
  )
  if (
    !status.success ||
    !status.data.capabilities.includes(ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY) ||
    !status.data.capabilities.includes(ORCHESTRATION_PAIRED_TERMINAL_REUSE_RUNTIME_CAPABILITY)
  ) {
    throw new OrchestrationError(
      'incompatible_runtime',
      'The paired server does not support fenced terminal reuse. No effects were applied.',
      noEffects
    )
  }
  return status.data.runtimeId
}
