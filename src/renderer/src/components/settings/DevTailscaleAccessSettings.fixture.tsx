import { defineFixture } from '../../component-fixtures/component-fixture'
import { DevTailscaleAccessSettings } from './DevTailscaleAccessSettings'

const grant = {
  id: 'synthetic-grant',
  crmUserId: 'example-user',
  organizationId: 'example-org',
  tailscaleLogin: 'example@example.test',
  botId: 'example-bot',
  accountId: 'example-teammate',
  shareId: 'example-share',
  operations: ['chat.read'],
  expiresAt: Date.now() + 24 * 60 * 60 * 1000
}

function setup(enabled: boolean): void {
  const marker = document.createElement('meta')
  marker.name = 'orca-crm-gated'
  marker.content = 'dev'
  document.head.append(marker)
  const originalFetch = globalThis.fetch
  globalThis.fetch = (input, options) =>
    String(input).includes('/orca-auth/profile')
      ? Promise.resolve(
          Response.json({
            displayName: 'Example Owner',
            initials: 'EO',
            epoch: 'a'.repeat(32),
            storageScope: 'a'.repeat(64),
            devAccess: { owner: true, connected: true, enabled, shares: [] }
          })
        )
      : String(input).includes('/orca-auth/dev-access')
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                enabled,
                configuredEnabled: enabled,
                identityMethod: 'tailscale-user-login',
                policyStatus: 'configured',
                grantStore: 'host-file',
                grantStoreStatus: 'configured',
                revision: 'fixture-revision',
                shares: [{ ...grant, name: 'Test agent' }],
                grants: [grant],
                runtimeBridgeReady: enabled
              }),
              { status: 200, headers: { 'content-type': 'application/json' } }
            )
          )
        : originalFetch(input, options)
}

export const defaultOff = defineFixture({
  width: 375,
  setup: () => setup(false),
  render: () => (
    <div className="min-h-[700px] bg-background p-4 text-foreground">
      <p className="mb-4 text-xs text-muted-foreground">Synthetic default-off fixture</p>
      <DevTailscaleAccessSettings />
    </div>
  )
})

export const authorizedOn = defineFixture({
  width: 375,
  setup: () => setup(true),
  render: () => (
    <div className="min-h-[700px] bg-background p-4 text-foreground">
      <p className="mb-4 text-xs text-muted-foreground">Synthetic authorized-on fixture</p>
      <DevTailscaleAccessSettings />
    </div>
  )
})
