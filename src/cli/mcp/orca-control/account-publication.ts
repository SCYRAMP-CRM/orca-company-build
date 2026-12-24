import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { OrcaAccountServerStatus } from '../../../shared/orca-account-server-sign-in'
import { ORCA_ACCOUNT_SCOPED_PUBLICATION_CAPABILITY } from '../../../shared/orca-account-runtime-capabilities'
import { RuntimeClientError } from '../../runtime/connection/types'
import {
  callAppRuntime,
  readAppRuntimeStatus,
  requireHostAccess,
  type AppRuntime
} from './app-runtime'
import { confirmOrcaAction } from './human-decision'

export function requireLocalOwner(client: AppRuntime): void {
  requireHostAccess()
  if (client.isRemote) {
    throw new RuntimeClientError(
      'forbidden',
      'Use an Orca user session on the host for this operation.'
    )
  }
}

async function readAccount(client: AppRuntime) {
  const { result, _meta } = await callAppRuntime<OrcaAccountServerStatus>(
    client,
    'orcaAccount.status',
    'Orca account status is unavailable on this host.'
  )
  if (result.state !== 'signed-in' || !result.userId) {
    throw new RuntimeClientError(
      'authentication_required',
      'Sign in through Orca Account Settings.'
    )
  }
  return {
    runtimeId: _meta.runtimeId,
    userId: result.userId,
    orgId: result.orgId ?? '',
    label: result.email ?? result.displayName ?? result.userId,
    organization: result.orgName ?? result.orgId
  }
}

export async function confirmAccountAction(
  server: McpServer,
  client: AppRuntime,
  action: string,
  signal: AbortSignal
) {
  requireLocalOwner(client)
  const status = await readAppRuntimeStatus(client)
  if (!status.result.capabilities?.includes(ORCA_ACCOUNT_SCOPED_PUBLICATION_CAPABILITY)) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'This host cannot bind publication to the approved account.'
    )
  }
  const account = await readAccount(client)
  if (account.runtimeId !== status._meta.runtimeId) {
    throw new RuntimeClientError('account_changed', 'The Orca host changed before confirmation.')
  }
  const organization = account.organization ? ` in ${account.organization}` : ''
  await confirmOrcaAction(server, `${action} using ${account.label}${organization}?`, signal)
  const current = await readAccount(client)
  if (
    account.runtimeId !== current.runtimeId ||
    account.userId !== current.userId ||
    account.orgId !== current.orgId
  ) {
    throw new RuntimeClientError(
      'account_changed',
      'The Orca account or host changed during confirmation.'
    )
  }
  return {
    preflightRuntimeId: account.runtimeId,
    expectedAccount: { userId: account.userId, orgId: account.orgId },
    signal
  }
}

export function accountOperationValue<T>(
  operation: { status: 'ok'; value: T } | { status: 'reconnect-required' | 'unconfigured' }
): T {
  if (operation.status === 'ok') {
    return operation.value
  }
  if (operation.status === 'reconnect-required') {
    throw new RuntimeClientError(
      'authentication_required',
      'Sign in through Orca Account Settings.'
    )
  }
  throw new RuntimeClientError(
    'authentication_unconfigured',
    'Orca account services are unavailable on this host.'
  )
}
