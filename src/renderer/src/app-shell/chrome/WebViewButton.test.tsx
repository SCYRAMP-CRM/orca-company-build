// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WebViewButton } from './WebViewButton'

function renderButton(): void {
  render(
    <TooltipProvider>
      <WebViewButton />
    </TooltipProvider>
  )
}

describe('WebViewButton', () => {
  afterEach(() => {
    cleanup()
    delete (window as unknown as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__
  })

  it('opens the Web View with the Orca server as the only device in the desktop app', () => {
    renderButton()
    fireEvent.click(screen.getByRole('button', { name: 'Web View' }))
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(1)
    expect(tabs[0].textContent).toContain('Orca server')
    expect(screen.getByTitle('Orca server').getAttribute('src')).toBe('http://127.0.0.1:16787/')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows nothing in the web app, which is itself the web view', () => {
    ;(window as unknown as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__ = true
    renderButton()
    expect(screen.queryByRole('button', { name: 'Web View' })).toBeNull()
  })
})
