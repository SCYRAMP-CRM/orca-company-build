// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { translate } from '@/i18n/i18n'
import WebWhatsApp from './WebWhatsApp'
import { webSearchChoices } from './web-route-search-model'
import { resolveWebRoute, webRouteUrl } from './web-route'

// The test page must not try to load the embedded app.
beforeEach(() => {
  ;(
    window as unknown as { happyDOM: { settings: { disableIframePageLoading: boolean } } }
  ).happyDOM.settings.disableIframePageLoading = true
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.head.querySelector('meta[name="orca-crm-gated"]')?.remove()
})

const serve = (...states: (object | Error)[]) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    const next = states.length > 1 ? states.shift() : states[0]
    if (next instanceof Error) {
      throw next
    }
    return new Response(JSON.stringify(next))
  })

it('shows the setup steps and the empty setting names until keys exist', async () => {
  const fetched = serve({ state: 'needs-keys', missing: ['SUPABASE_SERVICE_ROLE_KEY'] })
  render(<WebWhatsApp />)
  expect(await screen.findByText('WhatsApp needs setting up')).toBeTruthy()
  expect(screen.getByText('SUPABASE_SERVICE_ROLE_KEY')).toBeTruthy()
  expect(document.querySelector('iframe')).toBeNull()
  expect(String(fetched.mock.calls[0][0])).toMatch(/:16795\/__orca-whatsapp\/status$/)
})

it('says when nothing is running, and opens the app once it is ready', async () => {
  serve(new Error('refused'), { state: 'ready', missing: [] })
  render(<WebWhatsApp />)
  expect(await screen.findByText('WhatsApp is not running on the PC')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  await waitFor(() => expect(screen.getByTitle('WhatsApp').tagName).toBe('IFRAME'))
  expect(screen.getByTitle('WhatsApp').getAttribute('src')).toMatch(
    /:16795\/#orcaMode=(light|dark)$/
  )
})

it('is offered on Orca Dev only', () => {
  expect(webSearchChoices(translate).some((choice) => choice.id === 'whatsapp')).toBe(false)
  const meta = document.createElement('meta')
  meta.name = 'orca-crm-gated'
  meta.content = 'dev'
  document.head.append(meta)
  expect(webSearchChoices(translate).some((choice) => choice.id === 'whatsapp')).toBe(true)
  const url = new URL(webRouteUrl('/orca', 'whatsapp'), 'https://example.test')
  expect(url.search).toBe('?page=whatsapp')
  expect(resolveWebRoute(url)).toBe('whatsapp')
})
