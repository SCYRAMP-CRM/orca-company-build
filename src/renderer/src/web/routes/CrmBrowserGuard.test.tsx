// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { CrmBrowserGuard } from './CrmBrowserGuard'

afterEach(cleanup)

it('leaves the native or ungated web app intact without a CRM profile request', () => {
  document.querySelector('meta[name="orca-crm-gated"]')?.remove()
  const request = vi.spyOn(globalThis, 'fetch')
  try {
    render(
      <CrmBrowserGuard>
        <div>Example native content</div>
      </CrmBrowserGuard>
    )
    expect(screen.getByText('Example native content')).toBeTruthy()
    expect(request).not.toHaveBeenCalled()
  } finally {
    request.mockRestore()
  }
})
