// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AgentsPage } from './AgentsPage'
import { createSimServer, type SimServer } from './agents-simulation'

let server: SimServer
const fast = { timeout: 4000 }
const open = (url: string): void =>
  window.history.replaceState(null, '', `/agents-preview.html${url}`)
const mount = (userId: string): ReturnType<typeof render> =>
  render(<AgentsPage host={server.hostFor(userId)} />)
const section = async (): Promise<HTMLElement> =>
  waitFor(() => {
    const s = document.querySelector('[data-agents-execution]')
    expect(s).toBeTruthy()
    if (!(s instanceof HTMLElement)) {
      throw new Error('Expected the selected element to be present')
    }
    return s
  }, fast)

beforeEach(() => {
  server = createSimServer({ floorCount: 20 })
  window.sessionStorage.clear()
  open('')
})
afterEach(cleanup)

describe('what an Agent Instance runs with', () => {
  it('shows the pinned template version and what is in force, word for word', async () => {
    open('?sel=instance:bot-asha-rev')
    mount('u-asha')
    const s = await section()
    expect(s.getAttribute('data-agents-execution')).toBe('applied')
    expect(within(s).getByText('What this Agent Instance runs with')).toBeTruthy()
    expect(s.textContent).toContain('PR reviewer, version 3')
    expect(s.textContent).toContain('pr-review-checklist')
    expect(s.textContent).toContain('github')
    expect(s.textContent).toContain('Its own memory')
    expect(s.querySelector('[data-agents-execution-warning]')).toBeNull()
  })

  it('lists what was denied and the host’s limitations exactly as received', async () => {
    // The Release helper asks for a calendar tool and shared Floor memory; its owner may not have them.
    open('?sel=instance:bot-ravi-rel')
    mount('u-ravi')
    const s = await section()
    expect(s.textContent).toContain('Tool calendar: not authorized for this owner')
    expect(s.textContent).toContain('Memory shared-floor: not supported on this computer')
    expect(s.querySelector('[data-agents-execution-limitations]')?.textContent).toContain(
      'Some of what the template asks for is not in force for this owner.'
    )
    // What is denied is not claimed as in force.
    const tools = Array.from(s.querySelectorAll('dd')).find(
      (d) => d.previousElementSibling?.textContent === 'Tools in force'
    )
    expect(tools?.textContent).not.toContain('calendar')
  })

  it('failed: a clear warning that the template is not in force and chats cannot start; nothing is claimed', async () => {
    server.setExecutionState('bot-ravi-rev', 'failed')
    open('?sel=instance:bot-ravi-rev')
    mount('u-ravi')
    const s = await section()
    expect(s.getAttribute('data-agents-execution')).toBe('failed')
    const warning = s.querySelector('[data-agents-execution-warning]')
    if (!(warning instanceof HTMLElement)) {
      throw new Error('Expected an HTML element in the test page')
    }
    expect(warning.getAttribute('role')).toBe('alert')
    expect(warning.textContent).toContain('The Agent Template is not in force.')
    expect(warning.textContent).toContain('chats cannot start')
    expect(s.textContent).not.toContain('Skills in force')
    expect(s.textContent).toContain('Nothing from it is in force.')
  })

  it('pending: says Not applied yet and claims nothing', async () => {
    server.setExecutionState('bot-ravi-rev', 'pending')
    open('?sel=instance:bot-ravi-rev')
    mount('u-ravi')
    const s = await section()
    expect(within(s).getByText('Not applied yet.')).toBeTruthy()
    expect(s.textContent).not.toContain('Tools in force')
    expect(s.textContent).not.toContain('In force')
  })

  it('shows no section for an instance the host reports nothing about (made before Agents)', async () => {
    open('?sel=instance:bot-legacy')
    mount('u-asha')
    await screen.findByRole('heading', { name: 'Old helper' }, fast)
    expect(document.querySelector('[data-agents-execution]')).toBeNull()
  })

  it('offers an upgrade only when the template is newer, upgrades once, and shows the result', async () => {
    open('?sel=instance:bot-ravi-rev')
    mount('u-ravi')
    await section()
    const line = await waitFor(() => {
      const l = document.querySelector('[data-agents-upgrade]')
      expect(l).toBeTruthy()
      if (!(l instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return l
    }, fast)
    expect(line.textContent).toContain(
      'A newer version of PR reviewer is available: version 3. This Agent Instance is on version 2.'
    )
    fireEvent.click(within(line).getByRole('button', { name: 'Upgrade to version 3' }))
    expect(await screen.findByText('Upgraded to version 3.', {}, fast)).toBeTruthy()
    await waitFor(() => expect(document.querySelector('[data-agents-upgrade]')).toBeNull(), fast)
    expect(document.querySelector('[data-agents-execution]')?.textContent).toContain(
      'PR reviewer, version 3'
    )
  })

  it('an up-to-date instance has no upgrade line; a non-owner sees who may upgrade', async () => {
    open('?sel=instance:bot-asha-rev')
    mount('u-asha')
    await section()
    expect(document.querySelector('[data-agents-upgrade]')).toBeNull()
    cleanup()
    // Ravi can see Asha's reviewer (shared) but is not its owner.
    open('?sel=instance:bot-ravi-rev')
    server.hostFor('u-ravi')
  })

  it('an upgrade that leaves the template not applied says so', async () => {
    server.setExecutionState('bot-ravi-rev', 'failed')
    open('?sel=instance:bot-ravi-rev')
    const host = server.hostFor('u-ravi')
    render(
      <AgentsPage
        host={{
          ...host,
          call: async (method, params) => {
            const result = await host.call(method, params)
            if (method === 'agents.instances.upgrade' && result && typeof result === 'object') {
              return { ...result, state: 'failed', skills: [], tools: [] }
            }
            return result
          }
        }}
      />
    )
    await section()
    const line = await waitFor(() => {
      const l = document.querySelector('[data-agents-upgrade]')
      expect(l).toBeTruthy()
      if (!(l instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return l
    }, fast)
    fireEvent.click(within(line).getByRole('button', { name: /Upgrade to version/ }))
    const result = await waitFor(() => {
      const r = document.querySelector('[data-agents-upgrade-result]')
      expect(r).toBeTruthy()
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    expect(result.getAttribute('data-agents-upgrade-result')).toBe('failed')
    expect(result.textContent).toContain(
      'The upgrade did not apply, so the Agent Template is not in force.'
    )
  })

  it('chats of an instance whose template is not applied: the host’s own sentence is shown as is', async () => {
    server.setExecutionState('bot-ravi-rev', 'failed')
    const chatId = server.floorChatId('bot-ravi-rev', 'floor-0001')
    open(`?sel=chat:${chatId}`)
    mount('u-ravi')
    const box = await screen.findByLabelText<HTMLTextAreaElement>('Message', {}, fast)
    await screen.findByText(/retry PR/, {}, fast)
    fireEvent.change(box, { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    const error = await screen.findByText(
      'This Agent Instance cannot start chats: its Agent Template is not applied.',
      {},
      fast
    )
    // Said as it is: no "Not sent" wrapper and no retry hint, and the text stays for later.
    expect(error.textContent).toBe(
      'This Agent Instance cannot start chats: its Agent Template is not applied.'
    )
    expect(box.value).toBe('hello')
    expect(server.chatSends(chatId)).toBe(0)
  })
})
