// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localSamCrmOrigin, probeLocalSamCrm } from './sam-crm-local-screen'
import { samCrmInitialPath } from './sam-crm-route'
import { WebRouteShell } from './WebRouteShell'

const APP = 'https://pc.example.test:16787'
const ELSEWHERE = 'https://pc.example.test:21480'

function meta(name: string): HTMLMetaElement {
  const element = document.createElement('meta')
  element.name = name
  element.content = 'dev'
  document.head.append(element)
  return element
}

/** The server answers (or not); every other request stays pending, as the Build button's poll would. */
function stubScreen(answers: boolean): ReturnType<typeof vi.fn> {
  const fetchStub = vi.fn((input: unknown) => {
    if (String(input) !== `${APP}/orca-samcrm/ready`) {
      return new Promise<Response>(() => {})
    }
    return answers
      ? Promise.resolve(Response.json({ ok: true }))
      : Promise.reject(new TypeError('Failed to fetch'))
  })
  vi.stubGlobal('fetch', fetchStub)
  return fetchStub
}

async function openCrm(address = '/?page=crm'): Promise<void> {
  const { happyDOM } = window as unknown as {
    happyDOM: { settings: { disableIframePageLoading: boolean }; setURL: (url: string) => void }
  }
  happyDOM.settings.disableIframePageLoading = true
  happyDOM.setURL(APP + address)
  await act(async () => {
    render(<WebRouteShell orca={<div>orca workspace</div>} />)
  })
}

function frame(): HTMLIFrameElement | null {
  return document.querySelector('iframe')
}

/** A message as the framed page would send it. happy-dom loads no frame here, so its window is a stand-in. */
async function message(data: unknown, origin = APP): Promise<void> {
  const child = {}
  Object.defineProperty(frame(), 'contentWindow', { configurable: true, value: child })
  const event = new MessageEvent('message', { data, origin })
  Object.defineProperty(event, 'source', { value: child })
  await act(async () => {
    window.dispatchEvent(event)
  })
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.head.querySelectorAll('meta[name^="orca-"]').forEach((element) => element.remove())
})

describe('where this computer’s CRM screen is looked for', () => {
  it('is this https address, and only without a built-in SamCRM or CRM gate', () => {
    const here = { protocol: 'https:', origin: APP }
    expect(localSamCrmOrigin(here)).toBe(APP)
    expect(localSamCrmOrigin({ ...here, protocol: 'http:' })).toBeNull()
    for (const name of ['orca-sam-crm', 'orca-crm-gated']) {
      const element = meta(name)
      expect(localSamCrmOrigin(here)).toBeNull()
      element.remove()
    }
  })

  it('counts anything but a clear yes as no answer', async () => {
    const answer = (response: Response): typeof fetch => vi.fn(() => Promise.resolve(response))
    expect(await probeLocalSamCrm(APP, answer(Response.json({ ok: true })))).toBe(true)
    expect(await probeLocalSamCrm(APP, answer(Response.json({ ok: false })))).toBe(false)
    expect(await probeLocalSamCrm(APP, answer(new Response('', { status: 403 })))).toBe(false)
    expect(await probeLocalSamCrm(APP, answer(new Response('<html>')))).toBe(false)
  })

  it('opens the page an Orca address asks for', () => {
    expect(samCrmInitialPath('?page=crm', '')).toBe('/dashboard')
    expect(samCrmInitialPath('?page=crm&section=files', '')).toBe('/files')
    expect(samCrmInitialPath('?page=crm&section=usage', '')).toBe('/dashboard')
    expect(samCrmInitialPath('?page=crm&path=%2Fprojects%2F7', '#t')).toBe('/projects/7#t')
    expect(samCrmInitialPath('?page=crm&path=%2F%2Fevil.test', '')).toBe('/dashboard')
  })
})

describe('the CRM page in Orca Build', () => {
  it("keeps Orca's own CRM page when the server does not answer", async () => {
    stubScreen(false)
    await openCrm()
    expect(screen.getByRole('button', { name: 'Connections' })).toBeTruthy()
    expect(frame()).toBeNull()
  })

  it('frames SamCRM when it answers', async () => {
    stubScreen(true)
    await openCrm('/?page=crm&path=%2Fprojects')
    expect(frame()?.getAttribute('src')).toBe(`${APP}/orca-samcrm/frame?path=%2Fprojects`)
    expect(frame()?.hasAttribute('name')).toBe(false)
    expect(screen.queryByRole('button', { name: 'Connections' })).toBeNull()
  })

  it('follows the CRM page only from its own frame and origin', async () => {
    stubScreen(true)
    await openCrm()
    const route = { source: 'sam-crm-screen', kind: 'route', path: '/goals' }
    await message(route, ELSEWHERE)
    expect(window.location.search).toBe('?page=crm')
    await message(route)
    expect(window.location.search).toBe('?page=crm&path=%2Fgoals')
    await message({ ...route, path: '//evil.test' })
    expect(window.location.search).toBe('?page=crm')
  })

  it('opens Notes on the frame shortcut', async () => {
    stubScreen(true)
    await openCrm()
    await message({ source: 'sam-crm-screen', kind: 'tools' })
    expect(await screen.findByRole('dialog', { name: 'Notes' })).toBeTruthy()
  })

  it("gives Orca's page back when the frame never speaks, and keeps the frame when it does", async () => {
    vi.useFakeTimers()
    stubScreen(true)
    await openCrm()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000)
    })
    expect(frame()).toBeNull()
    expect(screen.getByRole('button', { name: 'Connections' })).toBeTruthy()

    cleanup()
    await openCrm()
    await message({ source: 'sam-crm-screen', kind: 'hello' })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_000)
    })
    expect(frame()).toBeTruthy()
  })

  it('does not ask where SamCRM is embedded', async () => {
    const fetchStub = stubScreen(true)
    meta('orca-sam-crm')
    await openCrm()
    expect(fetchStub.mock.calls.some(([input]) => String(input).includes('orca-samcrm'))).toBe(
      false
    )
  })
})
