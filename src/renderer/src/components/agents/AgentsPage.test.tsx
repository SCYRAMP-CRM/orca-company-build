// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentsRpc } from '../../../../shared/agents/agents-contract'
import { AgentsPage } from './AgentsPage'
import { createSimServer, type SimServer } from './agents-simulation'

let server: SimServer

function mount(userId: string): ReturnType<typeof render> {
  return render(<AgentsPage host={server.hostFor(userId)} />)
}
const fast = { timeout: 4000 }

beforeEach(() => {
  server = createSimServer({ floorCount: 1000 })
  window.history.replaceState(null, '', '/agents-preview.html')
  window.sessionStorage.clear()
})
afterEach(cleanup)

describe('Agents page workflow (simulation)', () => {
  it('lists only authorized agents once, regardless of the number of visible instances', async () => {
    mount('u-ravi')
    expect(await screen.findByText(/Simulation: made-up/)).toBeTruthy()
    // Ravi may see 2 of the 3 templates (the private one is not his) and 3 of the 4 instances.
    await waitFor(
      () => expect(document.querySelectorAll('[data-agent-kind="template"]')).toHaveLength(2),
      fast
    )
    expect(document.querySelectorAll('[data-agent-kind="instance"]')).toHaveLength(0)
    expect(screen.queryByRole('tab', { name: 'Instances' })).toBeNull()
    expect(screen.queryByText('Finance drafts (private)')).toBeNull()
    expect(screen.queryByText('Old helper')).toBeNull()
  })

  it('omits a built-in template until it has a visible instance', async () => {
    const host = server.hostFor('u-ravi')
    render(
      <AgentsPage
        host={{
          ...host,
          call: async (method, params) => {
            const response = await host.call(method, params)
            if (method !== 'agents.templates.list') {
              return response
            }
            const page = response as AgentsRpc['agents.templates.list'][1]
            const [first] = page.items
            return {
              ...page,
              total: page.total + 2,
              items: [
                ...page.items,
                {
                  ...first,
                  id: 'b-unused',
                  name: 'Unused built-in',
                  origin: 'builtin',
                  instanceCount: 0
                },
                {
                  ...first,
                  id: 'b-used',
                  name: 'Used built-in',
                  origin: 'builtin',
                  instanceCount: 1
                }
              ]
            } as typeof response
          }
        }}
      />
    )
    expect(await screen.findByRole('button', { name: 'Used built-in' }, fast)).toBeTruthy()
    expect(screen.queryByText('Unused built-in')).toBeNull()
  })

  it.each(['agents.templates.create', 'agents.instances.create'])(
    'retries %s with the same actor and request after losing a reply and remounting',
    async (lost) => {
      const host = server.hostFor('u-ravi')
      const before = await host.call('agents.instances.list', {})
      window.history.replaceState(null, '', '/agents-preview.html?sel=new-template')
      render(
        <AgentsPage
          host={{
            ...host,
            call: async (method, params) => {
              const response = await host.call(method, params)
              if (method === lost) {
                throw new Error('reply lost')
              }
              return response
            }
          }}
        />
      )
      fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Release QA' } })
      fireEvent.change(screen.getByLabelText('Provider engine'), { target: { value: 'codex' } })
      const button = screen.getByRole('button', { name: 'Create template' })
      fireEvent.click(button)
      fireEvent.click(button)
      await screen.findByText('reply lost', {}, fast)
      cleanup()
      mount('u-ravi')
      const retry = await screen.findByRole('button', { name: 'Retry creation' }, fast)
      expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Release QA')
      expect(server.calls.get('agents.templates.create')).toBe(1)
      fireEvent.click(retry)
      await screen.findByRole('heading', { name: 'Release QA' }, fast)
      const templates = await host.call('agents.templates.list', { query: 'Release QA' })
      expect(templates.total).toBe(1)
      expect((await host.call('agents.instances.list', {})).total).toBe(before.total + 1)
      expect(
        (await host.call('agents.instances.list', { templateId: templates.items[0].id })).items
      ).toMatchObject([{ name: 'Release QA', engine: 'codex', templateVersion: 1 }])
    }
  )

  it('keeps an unlinked agent listed beside the templates until it is linked', async () => {
    window.history.replaceState(null, '', '/agents-preview.html?sel=instances')
    mount('u-asha')
    fireEvent.click(await screen.findByRole('button', { name: 'Old helper' }, fast))
    await screen.findByRole('heading', { name: 'Old helper' }, fast)
    expect(document.querySelectorAll('[data-agent-id="bot-legacy"]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-agent-kind="template"]')).toHaveLength(3)
    expect(document.querySelectorAll('[data-agent-kind="instance"]')).toHaveLength(1)
    expect(screen.queryByRole('tab', { name: 'Instances' })).toBeNull()
    expect(new URLSearchParams(window.location.search).get('sel')).toBe('instance:bot-legacy')
  })

  it('replaces a legacy template tab in place, then opens only the authorized instance', async () => {
    window.history.replaceState(
      null,
      '',
      '/agents-preview.html?sel=template:tpl-release&tab=instances'
    )
    const count = window.history.length
    mount('u-ravi')
    const row = await screen.findByRole('button', { name: /Release bot/ }, fast)
    expect(screen.queryByRole('tab', { name: 'Instances' })).toBeNull()
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('instance')
    expect(screen.getByRole('tab', { name: 'Instance' }).getAttribute('aria-selected')).toBe('true')
    expect(window.history.length).toBe(count)
    fireEvent.click(row)
    await screen.findByRole('heading', { name: 'Release bot' }, fast)
    expect(new URLSearchParams(window.location.search).get('sel')).toBe('instance:bot-ravi-rel')
  })

  it('create template -> create instance -> assign Floor -> open chat -> create and reassign an issue', async () => {
    // This person has the Orca screen, so Open chat goes to it (the host), not into the page.
    server = createSimServer({ memberOrcaScreen: true })
    mount('u-ravi')
    fireEvent.click(await screen.findByRole('button', { name: /New$/ }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Triage helper' } })
    fireEvent.change(screen.getByLabelText('Instructions'), {
      target: { value: 'Triage new issues.' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create template' }))
    // Lands on the new template, version 1.
    expect(await screen.findByRole('heading', { name: 'Triage helper' }, fast)).toBeTruthy()

    expect(screen.queryByRole('tab', { name: 'Instances' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Create instance' })).toBeNull()
    expect(document.querySelector('[data-local-instance]')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: 'Instance' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Create instance' }, fast))
    const templateId = new URLSearchParams(window.location.search).get('sel')!.split(':')[1]
    const first = await server.hostFor('u-ravi').call('agents.instances.list', { templateId })
    expect(first.items).toMatchObject([
      { name: 'Triage helper', engine: 'claude', templateVersion: 1 }
    ])
    const form = within(screen.getByRole('form', { name: 'Create instance' }))
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Triage one' } })
    fireEvent.change(screen.getByLabelText('Provider engine'), { target: { value: 'codex' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create instance' }))
    expect(await screen.findByRole('heading', { name: 'Triage one' }, fast)).toBeTruthy()
    const after = await server.hostFor('u-ravi').call('agents.instances.list', { templateId })
    expect(after.total).toBe(2)
    expect(after.items).toContainEqual(first.items[0])
    await waitFor(
      () =>
        expect(
          document.querySelector(`[data-agent-id="${templateId}"]`)?.getAttribute('aria-current')
        ).toBe('page'),
      fast
    )
    expect(document.querySelectorAll('[data-agent-kind="instance"]')).toHaveLength(0)
    // The engine is a provider chip, never called "agent".
    expect(document.querySelector('[data-agents-panel="instance"]')?.textContent).toContain('codex')

    fireEvent.click(screen.getByRole('tab', { name: 'Assigned Floors' }))
    expect(await screen.findByText('Not assigned to any Floor yet.', {}, fast)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Assign Floor' }))
    fireEvent.change(screen.getByLabelText('Search Floors'), { target: { value: 'Payroll' } })
    fireEvent.click(await screen.findByRole('option', { name: /^Payroll floor-0004$/ }, fast))
    fireEvent.click(screen.getByRole('button', { name: /^Assign Payroll/ }))
    const row = await waitFor(() => {
      const r = document.querySelector('[data-agents-floor-row="floor-0004"]')
      expect(r).toBeTruthy()
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    // One main chat, named for the Floor, with the instance named as its author.
    expect(row.querySelector('[data-agents-chat-name]')?.textContent).toBe(
      'Main chat: Payroll by Triage one'
    )

    fireEvent.click(within(row).getByRole('button', { name: 'Open chat' }))
    await waitFor(() => expect(server.opened.length).toBe(1), fast)
    expect(server.opened[0].instanceId).toMatch(/^bot-sim-/)
    // Opening again does not create a second chat or a second row.
    fireEvent.click(within(row).getByRole('button', { name: 'Open chat' }))
    await waitFor(() => expect(server.opened.length).toBe(2), fast)
    expect(server.opened[1].chatId).toBe(server.opened[0].chatId)
    expect(document.querySelectorAll('[data-agents-floor-row]').length).toBe(1)

    // New issue from the chat; origin chat is recorded.
    fireEvent.click(within(row).getByRole('button', { name: 'New goal from this chat' }))
    fireEvent.change(await screen.findByLabelText('Title'), {
      target: { value: 'Fix payroll export' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create goal' }))
    const issue = await waitFor(() => {
      const r = document.querySelector('[data-agents-issue]')
      expect(r?.textContent).toContain('Fix payroll export')
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    expect(issue.textContent).toContain('Floor Payroll')
    fireEvent.click(within(issue).getAllByRole('button')[0])
    expect(within(issue).getByText('Open originating chat')).toBeTruthy()
    expect(issue.textContent).toContain('Created by')

    // Reassign to Ravi's reviewer: still one issue, creator and origin unchanged.
    const detail = issue.querySelector('[data-agents-issue-detail]')
    if (!(detail instanceof HTMLElement)) {
      throw new Error('Expected an HTML element in the test page')
    }
    fireEvent.change(within(detail).getByLabelText('New assignee: Search instances'), {
      target: { value: 'reviewer' }
    })
    const assigneeList = within(detail).getByRole('listbox', { name: 'New assignee' })
    fireEvent.click(
      await within(assigneeList).findByRole('option', { name: /Ravi.s reviewer/ }, fast)
    )
    fireEvent.click(within(detail).getByRole('button', { name: 'Reassign' }))
    await waitFor(
      () =>
        expect(document.querySelector('[data-agents-issue-detail]')?.textContent).toContain(
          'Ravi’s reviewer'.replace('’', "'")
        ),
      fast
    )
    expect(document.querySelectorAll('[data-agents-issue]').length).toBe(1)
    expect(document.querySelector('[data-agents-issue-detail]')?.textContent).toContain(
      'Triage one'
    )
  })

  it('shows an instance with 1,000 Floors as 50 rows at a time, searchable, without opening any chat', async () => {
    window.history.replaceState(null, '', '/agents-preview.html?sel=instance:bot-ravi-rel')
    mount('u-ravi')
    fireEvent.click(await screen.findByRole('tab', { name: 'Assigned Floors' }, fast))
    await waitFor(
      () => expect(document.querySelectorAll('[data-agents-floor-row]').length).toBe(50),
      fast
    )
    expect(screen.getByText('Showing 50 of 1000')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    await waitFor(
      () => expect(document.querySelectorAll('[data-agents-floor-row]').length).toBe(100),
      fast
    )
    fireEvent.change(screen.getByLabelText('Search assigned Floors'), {
      target: { value: 'floor-0777' }
    })
    await waitFor(
      () => expect(document.querySelectorAll('[data-agents-floor-row]').length).toBe(1),
      fast
    )
    expect(server.opened.length).toBe(0)
  })

  it('shared-issue case: an issue another person created and shared shows both, without duplicates', async () => {
    window.history.replaceState(null, '', '/agents-preview.html?sel=home')
    mount('u-ravi')
    const row = await waitFor(() => {
      const r = document.querySelector('[data-agents-issue="iss-4"]')
      expect(r).toBeTruthy()
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    expect(row.textContent).toContain('created by Asha')
    expect(row.textContent).toContain('Shared with 1')
    expect(document.querySelectorAll('[data-agents-issue="iss-4"]').length).toBe(1)
  })

  it('denies cleanly: a device that is not bound to a user, and a server error with retry', async () => {
    mount('u-nobody')
    expect(
      await screen.findByText(
        'This device is not set up for Agents yet. Ask the owner to add you (device 3b9f1c2d-aaaa-4bbb-8ccc-0123456789ab).',
        {},
        fast
      )
    ).toBeTruthy()
    cleanup()
    const base = server.hostFor('u-ravi')
    render(
      <AgentsPage
        host={{
          ...base,
          call: () => Promise.reject(Object.assign(new Error('boom'), { code: 'unavailable' }))
        }}
      />
    )
    // A failed access check is its own generic state: never the server's own words.
    expect(
      await screen.findByText('Could not check what this device may open.', {}, fast)
    ).toBeTruthy()
    expect(document.body.textContent).not.toContain('boom')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })

  it('does not let a view-only person make instances or edit a template', async () => {
    window.history.replaceState(null, '', '/agents-preview.html?sel=template:tpl-release')
    mount('u-meera')
    expect(await screen.findByRole('heading', { name: 'Release helper' }, fast)).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Instructions' }))
    expect(screen.getByLabelText<HTMLTextAreaElement>('Instructions').disabled).toBe(true)
    expect(screen.getByText('You can use this template but not change it.')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Instance' }))
    expect(screen.queryByRole('button', { name: 'Create instance' })).toBeNull()
    expect(
      await screen.findByText(
        'You may read this template but not make instances from it.',
        {},
        fast
      )
    ).toBeTruthy()
  })
})
