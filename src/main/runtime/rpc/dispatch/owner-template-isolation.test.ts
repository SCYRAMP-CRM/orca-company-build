import { expect, it } from 'vitest'
import { OWNER_TEMPLATE_MAINTENANCE } from '../../../../shared/agents/owner-template-maintenance'
import { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ALL_RPC_METHODS } from '../methods/rpc-method-registry'

it('does not accept owner template maintenance through the shared dispatcher even for a paired desktop', async () => {
  const dispatcher = new RpcDispatcher({
    runtime: new OrcaRuntimeService(),
    methods: [...ALL_RPC_METHODS]
  })
  const request = {
    id: 'test',
    authToken: '',
    method: OWNER_TEMPLATE_MAINTENANCE,
    params: {
      action: 'setup',
      review: { dryRun: true },
      manifest: {
        ownerUserId: 'u-owner',
        organizationId: 'org-test',
        targets: [{ instanceId: 'old', expectedName: 'Existing' }]
      }
    }
  }
  for (const call of [
    dispatcher.dispatch(request, {
      callerScope: { kind: 'runtime-paired', grants: [] },
      pairedDeviceId: 'paired',
      clientKind: 'runtime'
    }),
    dispatcher.dispatch(request, {
      callerScope: { kind: 'mobile' },
      pairedDeviceId: 'phone',
      clientKind: 'mobile'
    }),
    dispatcher.dispatch(request, { callerScope: { kind: 'owner' } })
  ]) {
    expect(await call).toMatchObject({ ok: false })
  }
})
