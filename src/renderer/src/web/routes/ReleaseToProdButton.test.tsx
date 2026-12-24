// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ReleaseToProdButton } from './ReleaseToProdButton'

const SOURCE = 'a'.repeat(40)
const status = (extra: Record<string, unknown> = {}) => ({
  source: SOURCE,
  live: 'b'.repeat(40),
  released: 'c'.repeat(40),
  uncommitted: 0,
  phase: 'idle',
  ...extra
})

const reply = (body: unknown, code = 200): Response =>
  new Response(JSON.stringify(body), { status: code, headers: { 'Content-Type': 'application/json' } })

let requests: string[]
beforeEach(() => {
  requests = []
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function serve(answer: (query: URLSearchParams) => Response): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input), 'https://example.invalid')
    requests.push(`${url.pathname}?${url.searchParams}`)
    return answer(url.searchParams)
  })
}

async function open(): Promise<void> {
  render(<ReleaseToProdButton buildHref="https://example.invalid:16787/" />)
  fireEvent.click(screen.getByRole('button', { name: /build/i }))
}

it('says not available when the connector does not know the route', async () => {
  serve(() => reply({}, 404))
  await open()
  expect(await screen.findByText('Release to Prod is not available.')).toBeTruthy()
  expect(screen.queryByText(/Confirm: publish/)).toBeNull()
})

it('needs a second click naming the exact commit before it releases', async () => {
  serve((query) => reply(status(query.get('action') === 'release' ? { phase: 'checking' } : {})))
  await open()
  expect(await screen.findByText('Dev revision aaaaaaaa is ready to release.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Release to Prod' }))
  expect(requests.some((request) => request.includes('action=release'))).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Confirm: publish aaaaaaaa' }))
  await waitFor(() => expect(requests).toContain(`/orca-release?action=release&commit=${SOURCE}`))
  expect(await screen.findByText('Checking the release for private files…')).toBeTruthy()
})

it('shows what the check refused and offers no release button', async () => {
  serve(() => reply(status({ phase: 'failed', message: 'Not released: 1 private-data findings: GitHub token in notes.md. Build was not changed.' })))
  await open()
  expect(await screen.findByText(/GitHub token in notes\.md/)).toBeTruthy()
})

it('hides the button for a release that is already out and says what is not included', async () => {
  serve(() => reply(status({ released: SOURCE, uncommitted: 3 })))
  await open()
  expect(await screen.findByText('Everything committed in Dev is released.')).toBeTruthy()
  expect(screen.getByText('3 uncommitted files in Dev are not included.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Release to Prod' })).toBeNull()
})
