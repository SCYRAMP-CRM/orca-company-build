// @vitest-environment happy-dom
// The sidebar + menu: on a finger or a narrow window the four ways to add an agent are listed in the menu itself
// (no hover flyout to lose), and Manage agents opens the Agents page without reloading the page.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { BotSidebarNewMenu } from './BotSidebarNewMenu'

const onNewBot = vi.fn()
const onImport = vi.fn()

function stubMedia(flat: boolean): void {
  vi.stubGlobal('matchMedia', (query: string): MediaQueryList => ({
    matches: flat,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: () => true
  }))
}

function renderMenu(): void {
  render(
    <TooltipProvider>
      <BotSidebarNewMenu
        open
        onOpenChange={() => {}}
        canCreateGroup
        onNewBot={onNewBot}
        onImport={onImport}
        onNewGroup={() => {}}
      />
    </TooltipProvider>
  )
}

beforeEach(() => {
  vi.stubGlobal('__ORCA_WEB_CLIENT__', true)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  onNewBot.mockReset()
  onImport.mockReset()
})

it('lists every add command in the menu on a touch or narrow screen', () => {
  stubMedia(true)
  renderMenu()
  const names = screen.getAllByRole('menuitem').map((item) => item.textContent)
  expect(names).toEqual([
    'Start from scratch',
    'Browse Agent Templates',
    'From a link…',
    'Import from another app…',
    'New group',
    'Manage agents'
  ])
  fireEvent.click(screen.getByRole('menuitem', { name: 'Import from another app…' }))
  expect(onImport).toHaveBeenCalledTimes(1)
})

it('keeps the New agent flyout for a mouse on a wide window', () => {
  stubMedia(false)
  renderMenu()
  const names = screen.getAllByRole('menuitem').map((item) => item.textContent)
  expect(names).toEqual(['New agent', 'New group', 'Manage agents'])
})

it('opens the Agents page in place, keeping the page and anything typed in it', () => {
  stubMedia(true)
  const push = vi.spyOn(window.history, 'pushState')
  const popped = vi.fn()
  window.addEventListener('popstate', popped)
  renderMenu()
  const link = screen.getByRole('menuitem', { name: 'Manage agents' })
  const proceeded = fireEvent.click(link)
  expect(proceeded).toBe(false)
  expect(push).toHaveBeenCalledTimes(1)
  expect(String(push.mock.calls[0]?.[2])).toContain('page=agents')
  expect(popped).toHaveBeenCalledTimes(1)
  window.removeEventListener('popstate', popped)
  push.mockRestore()
})

it('leaves a modified click on Manage agents to the browser (new tab)', () => {
  stubMedia(true)
  const push = vi.spyOn(window.history, 'pushState')
  renderMenu()
  const proceeded = fireEvent.click(screen.getByRole('menuitem', { name: 'Manage agents' }), {
    ctrlKey: true
  })
  expect(proceeded).toBe(true)
  expect(push).not.toHaveBeenCalled()
  push.mockRestore()
})
