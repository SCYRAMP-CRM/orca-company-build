// @vitest-environment happy-dom
// The two sidebar tabs: each keeps its own search and scrolled list, the hidden one takes no focus,
// and nothing here writes to the app store, so the open chat and its draft cannot move.
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import type { VirtualizedScrollAnchor } from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import { SidebarDirectoryControls, SidebarDirectoryTabs } from './SidebarDirectory'
import { useSidebarDirectory } from './use-sidebar-directory'

function Harness() {
  const anchor = useRef<VirtualizedScrollAnchor>(null)
  const directory = useSidebarDirectory(true, anchor)
  return (
    <TooltipProvider>
      <div data-directory-shell="">
        <SidebarDirectoryTabs
          directory={directory}
          navigation={
            <SidebarDirectoryControls directory={directory}>
              <button type="button">Search</button>
            </SidebarDirectoryControls>
          }
          agents={<div data-bot-sidebar-list="">term:{directory.agentTerm}</div>}
          floors={<div data-worktree-sidebar="">term:{directory.floorTerm}</div>}
        />
      </div>
    </TooltipProvider>
  )
}

let view: ReturnType<typeof render>
const field = () => view.getByRole('searchbox') as HTMLInputElement
const tab = (name: string) => view.getByRole('tab', { name })
const open = (name: string) => act(() => void fireEvent.mouseDown(tab(name), { button: 0 }))
const type = (value: string) => act(() => void fireEvent.change(field(), { target: { value } }))
const panel = (name: string) =>
  view.container.querySelector<HTMLElement>(`[data-directory-panel="${name}"]`)!
const list = (selector: string) => view.container.querySelector<HTMLElement>(selector)!

beforeEach(() => {
  view = render(<Harness />)
})
afterEach(cleanup)

it('starts on Agents with exactly two tabs and one reachable list', () => {
  expect(view.getAllByRole('tab').map((node) => node.textContent)).toEqual(['Agents', 'Floors'])
  expect(tab('Agents').getAttribute('aria-selected')).toBe('true')
  expect(field().placeholder).toBe('Search agents')
  expect(panel('floors').hasAttribute('inert')).toBe(true)
  expect(panel('floors').getAttribute('aria-hidden')).toBe('true')
  expect(panel('agents').hasAttribute('inert')).toBe(false)
})

it('keeps one search per tab and clears only the tab on screen', () => {
  type('Design')
  open('Floors')
  expect(field().placeholder).toBe('Search floors')
  expect(field().value).toBe('')
  type('Sales')
  expect(list('[data-bot-sidebar-list]').textContent).toBe('term:design')
  expect(list('[data-worktree-sidebar]').textContent).toBe('term:sales')
  open('Agents')
  expect(field().value).toBe('Design')
  act(() => void fireEvent.click(view.getByRole('button', { name: 'Clear agent search' })))
  expect(field().value).toBe('')
  open('Floors')
  expect(field().value).toBe('Sales')
  act(() => void fireEvent.keyDown(field(), { key: 'Escape' }))
  expect(field().value).toBe('')
})

it('keeps both lists mounted, so each holds its own scroll position', () => {
  const agents = list('[data-bot-sidebar-list]')
  const floors = list('[data-worktree-sidebar]')
  agents.scrollTop = 120
  open('Floors')
  floors.scrollTop = 340
  open('Agents')
  open('Floors')
  expect(list('[data-bot-sidebar-list]')).toBe(agents)
  expect(list('[data-worktree-sidebar]')).toBe(floors)
  expect([agents.scrollTop, floors.scrollTop]).toEqual([120, 340])
})

it('never writes to the app store while switching, typing or clearing', () => {
  const before = useAppStore.getState()
  type('a')
  open('Floors')
  type('b')
  act(() => void fireEvent.click(view.getByRole('button', { name: 'Clear floor search' })))
  open('Agents')
  type('')
  expect(useAppStore.getState()).toBe(before)
})
