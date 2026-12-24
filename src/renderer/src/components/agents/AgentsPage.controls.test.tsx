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

beforeEach(() => {
  server = createSimServer({ floorCount: 1000 })
  open('?sel=home')
  window.sessionStorage.clear()
})
afterEach(cleanup)

describe('Agents page controls (simulation)', () => {
  it('edits a template into a new version, keeps the draft across a reload, and lists version history', async () => {
    open('?sel=template:tpl-pr-review&tab=instructions')
    mount('u-asha')
    const box = await screen.findByLabelText<HTMLTextAreaElement>('Instructions', {}, fast)
    fireEvent.change(box, { target: { value: 'Review carefully.' } })
    expect(screen.getByText(/Unsaved changes/)).toBeTruthy()
    // Reload: the draft comes back from this browser, per person and template.
    cleanup()
    mount('u-asha')
    const again = await screen.findByLabelText<HTMLTextAreaElement>('Instructions', {}, fast)
    expect(again.value).toBe('Review carefully.')
    fireEvent.change(screen.getByLabelText('What changed (optional)'), {
      target: { value: 'shorter' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save as version 4' }))
    await waitFor(() => expect(screen.getByText('No changes.')).toBeTruthy(), fast)
    fireEvent.click(screen.getByRole('tab', { name: 'Versions' }))
    await waitFor(
      () => expect(document.querySelectorAll('[data-agents-versions] li').length).toBe(4),
      fast
    )
    expect(screen.getAllByText(/shorter/).length).toBe(1)
  })

  it('two people editing one template: the second save is refused, nothing is overwritten', async () => {
    open('?sel=template:tpl-pr-review&tab=instructions')
    mount('u-asha')
    const box = await screen.findByLabelText<HTMLTextAreaElement>('Instructions', {}, fast)
    // Meanwhile someone else saves version 4 straight to the server.
    const other = server.hostFor('u-asha')
    const detail = await other.call('agents.templates.get', { templateId: 'tpl-pr-review' })
    await other.call('agents.templates.addVersion', {
      templateId: 'tpl-pr-review',
      baseVersion: 3,
      content: { ...detail.content, instructions: 'Their text' },
      requestKey: 'k-other'
    })
    fireEvent.change(box, { target: { value: 'My text' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save as version 4' }))
    expect(await screen.findByText(/Someone saved a newer version first/, {}, fast)).toBeTruthy()
    const now = await other.call('agents.templates.get', { templateId: 'tpl-pr-review' })
    expect(now.content.instructions).toBe('Their text')
    expect(now.currentVersion).toBe(4)
  })

  it('a retried click is one action: the same request key returns the first result', async () => {
    const host = server.hostFor('u-ravi')
    const first = await host.call('agents.instances.create', {
      templateId: 'tpl-release',
      name: 'Once',
      requestKey: 'same'
    })
    const second = await host.call('agents.instances.create', {
      templateId: 'tpl-release',
      name: 'Once',
      requestKey: 'same'
    })
    expect(second.id).toBe(first.id)
    const all = await host.call('agents.instances.list', { query: 'Once' })
    expect(all.total).toBe(1)
  })

  it('shares an issue and reassigns it as another person without duplicating it or losing its origin', async () => {
    mount('u-ravi')
    const row = await waitFor(() => {
      const r = document.querySelector('[data-agents-issue="iss-2"]')
      expect(r).toBeTruthy()
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    fireEvent.click(within(row).getAllByRole('button')[0])
    const detail = row.querySelector('[data-agents-issue-detail]')
    if (!(detail instanceof HTMLElement)) {
      throw new Error('Expected an HTML element in the test page')
    }
    const pickerList = within(detail).getByRole('listbox', { name: 'Add instance' })
    fireEvent.click(await within(pickerList).findByRole('option', { name: /Release bot/ }, fast))
    fireEvent.click(within(detail).getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(detail.textContent).toContain('Release bot (instance)'), fast)
    // Reassign it to the release bot; creator and origin stay.
    const assignList = within(detail).getByRole('listbox', { name: 'New assignee' })
    fireEvent.click(await within(assignList).findByRole('option', { name: /Release bot/ }, fast))
    fireEvent.click(within(detail).getByRole('button', { name: 'Reassign' }))
    await waitFor(() => expect(detail.textContent).toMatch(/Assignee\s*Release bot/), fast)
    expect(detail.textContent).toMatch(/Created by\s*Ravi/)
    expect(detail.textContent).toMatch(/Raised by instance\s*Ravi.s reviewer/)
    expect(document.querySelectorAll('[data-agents-issue="iss-2"]').length).toBe(1)
    const host = server.hostFor('u-ravi')
    const issues = await host.call('agents.issues.list', { filter: { query: 'retry' } })
    expect(issues.total).toBe(1)
    expect(issues.items[0].origin.instanceId).toBe('bot-ravi-rev')
  })

  it('filters by Floor, Standalone, status, template and CRM Project id', async () => {
    const host = server.hostFor('u-ravi')
    const ids = async (filter: object): Promise<string[]> =>
      (await host.call('agents.issues.list', { filter })).items.map((i) => i.id).sort()
    expect(await ids({ standalone: true })).toEqual(['iss-3'])
    expect(await ids({ floorId: 'floor-0002' })).toEqual(['iss-2'])
    expect(await ids({ crmProjectId: 'crm-123' })).toEqual(['iss-1'])
    expect(await ids({ templateId: 'tpl-release' })).toEqual(['iss-3'])
    expect(await ids({ status: ['needs_you'] })).toEqual(['iss-2'])
    expect(await ids({ creator: 'me' })).toEqual(['iss-1', 'iss-2', 'iss-3'])
    // The UI sends the same filters: Standalone only.
    mount('u-ravi')
    fireEvent.click(await screen.findByRole('button', { name: /Filters/ }, fast))
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: 'standalone' } })
    await waitFor(
      () => expect(document.querySelectorAll('[data-agents-issue]').length).toBe(1),
      fast
    )
    expect(document.querySelector('[data-agents-issue="iss-3"]')).toBeTruthy()
  })

  it('shows a Floor and a CRM Project as separate things with their own ids', async () => {
    mount('u-ravi')
    const row = await waitFor(() => {
      const r = document.querySelector('[data-agents-issue="iss-1"]')
      expect(r).toBeTruthy()
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    expect(row.textContent).toContain('Floor Billing')
    expect(row.textContent).toContain('CRM Project Acme invoicing (CRM)')
    fireEvent.click(within(row).getAllByRole('button')[0])
    expect(row.textContent).toContain('floor-0001')
    expect(row.textContent).toContain('crm-123')
  })

  it('moves between tabs with the arrow keys', async () => {
    open('?sel=template:tpl-pr-review')
    mount('u-asha')
    const first = await screen.findByRole('tab', { name: 'Overview' }, fast)
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    const instance = await screen.findByRole('tab', { name: 'Instance', selected: true }, fast)
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('instance')
    fireEvent.keyDown(instance, { key: 'ArrowRight' })
    await waitFor(
      () =>
        expect(
          screen.getByRole('tab', { name: 'Instructions' }).getAttribute('aria-selected')
        ).toBe('true'),
      fast
    )
    expect(window.location.search).toContain('tab=instructions')
  })

  it('never lists unauthorized rows: Meera sees neither Ravi’s private data nor others’ counts', async () => {
    open('')
    mount('u-meera')
    await waitFor(
      () => expect(document.querySelectorAll('[data-agent-kind="template"]')).toHaveLength(2),
      fast
    )
    expect(document.querySelectorAll('[data-agent-kind="instance"]')).toHaveLength(0)
    expect(screen.queryByRole('tab', { name: 'Instances' })).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: /Home/ }, fast))
    expect(await screen.findByText('No goals yet.', {}, fast)).toBeTruthy()
  })

  it('unlink keeps the chat and relink reuses it', async () => {
    const host = server.hostFor('u-ravi')
    const before = await host.call('agents.floors.listForInstance', { instanceId: 'bot-ravi-rev' })
    const chat = before.items[0].chat!.chatId
    await host.call('agents.floors.unassign', {
      instanceId: 'bot-ravi-rev',
      floorId: 'floor-0001',
      requestKey: 'u1'
    })
    const gone = await host.call('agents.floors.listForInstance', { instanceId: 'bot-ravi-rev' })
    expect(gone.total).toBe(1)
    const back = await host.call('agents.floors.assign', {
      instanceId: 'bot-ravi-rev',
      floorId: 'floor-0001',
      requestKey: 'r1'
    })
    expect(back.chat?.chatId).toBe(chat)
  })

  it('keeps a half-typed issue across a reload and clears it once the issue is made', async () => {
    mount('u-ravi')
    fireEvent.click(await screen.findByRole('button', { name: 'New goal' }, fast))
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Half typed' } })
    cleanup()
    mount('u-ravi')
    fireEvent.click(await screen.findByRole('button', { name: 'New goal' }, fast))
    expect((await screen.findByLabelText<HTMLInputElement>('Title')).value).toBe('Half typed')
    const form = document.querySelector('[data-agents-new-issue]')
    if (!(form instanceof HTMLElement)) {
      throw new Error('Expected an HTML element in the test page')
    }
    const assignees = within(form).getByRole('listbox', { name: 'Assign to Agent Instance' })
    fireEvent.click(await within(assignees).findByRole('option', { name: /Release bot/ }, fast))
    fireEvent.click(within(form).getByRole('button', { name: 'Create goal' }))
    await waitFor(() => expect(window.sessionStorage.length).toBe(0), fast)
  })
})
