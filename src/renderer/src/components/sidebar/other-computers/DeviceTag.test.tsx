// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const name: { current: string | null } = { current: 'This PC' }
vi.mock('./chat-names-store', () => ({ useThisComputerName: () => name.current }))
const web = { on: true }
vi.mock('@/app-shell/platform/web-client-location', () => ({ isWebClientLocation: () => web.on }))

import { DeviceTag } from './DeviceTag'

afterEach(cleanup)

it('names this computer under a thread of the web list', () => {
  const { container } = render(<DeviceTag />)
  expect(container.querySelector('[data-device-tag]')?.textContent).toBe('This PC')
})
it('shows nothing before the server has said its name, or outside the web app', () => {
  name.current = null
  expect(render(<DeviceTag />).container.innerHTML).toBe('')
  cleanup()
  name.current = 'This PC'
  web.on = false
  expect(render(<DeviceTag />).container.innerHTML).toBe('')
})
