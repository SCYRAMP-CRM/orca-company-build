import { defineFixture } from '../../component-fixtures/component-fixture'
import { CrmBrowserGuard } from './CrmBrowserGuard'

export const protectedView = defineFixture({
  width: 520,
  setup: () => {
    const marker = document.createElement('meta')
    marker.name = 'orca-crm-gated'
    marker.content = 'dev'
    document.head.append(marker)
  },
  render: () => (
    <CrmBrowserGuard>
      <div data-protected-view="" className="space-y-3 bg-background p-4 text-foreground">
        <h1 className="text-lg font-semibold">Example protected Orca view</h1>
        <label className="block text-sm" htmlFor="example-draft">
          Example draft
        </label>
        <input id="example-draft" className="rounded-md border border-input bg-input px-2 py-1" />
      </div>
    </CrmBrowserGuard>
  )
})
