// The lines of the persistent connection: a request out; a keepalive, its answer or refusal back.
import {
  isKeepaliveFrame,
  RuntimeRpcEnvelopeSchema,
  type ExpectedRuntimeSource,
  type RuntimeOrchestrationEnvelope,
  type RuntimeRpcResponse
} from '../../../shared/remote-runtime/rpc/runtime-rpc-envelope'

export type PersistentFrame =
  | { kind: 'keepalive' }
  | { kind: 'response'; response: RuntimeRpcResponse<unknown> }
  | { kind: 'refused'; message: string }

const INVALID = 'The Orca runtime returned an invalid response frame.'

export function readPersistentFrame(
  line: string,
  expected: { id: string | undefined; runtimeId: string | null }
): PersistentFrame {
  let raw: unknown
  try {
    raw = JSON.parse(line)
  } catch {
    return { kind: 'refused', message: INVALID }
  }
  if (isKeepaliveFrame(raw)) {
    return { kind: 'keepalive' }
  }
  const parsed = RuntimeRpcEnvelopeSchema.safeParse(raw)
  if (!parsed.success || '_keepalive' in parsed.data) {
    return { kind: 'refused', message: INVALID }
  }
  const response = parsed.data as RuntimeRpcResponse<unknown>
  if (
    response.id !== expected.id ||
    (response._meta?.runtimeId && response._meta.runtimeId !== expected.runtimeId)
  ) {
    return {
      kind: 'refused',
      message: 'The Orca runtime returned a mismatched response id or runtime.'
    }
  }
  return { kind: 'response', response }
}

export function persistentRequestLine(
  request: { id: string; authToken: unknown; method: string; params: unknown },
  envelope: RuntimeOrchestrationEnvelope | undefined,
  expectedRuntimeSource: ExpectedRuntimeSource | undefined
): string {
  return `${JSON.stringify({
    ...request,
    orchestrationCapability: envelope?.orchestrationCapability,
    orchestrationContractVersion: envelope?.orchestrationContractVersion,
    orchestrationRequestId: envelope?.orchestrationRequestId,
    compatibilityInvocationId: envelope?.compatibilityInvocationId,
    orchestrationCompatibilityEvidence: envelope?.orchestrationCompatibilityEvidence,
    expectedRuntimeSource
  })}\n`
}
