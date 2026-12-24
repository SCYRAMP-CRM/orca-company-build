// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ChatNamesStatus } from '../../../../shared/chat-names/chat-names-contract'
import { AddThisDevicePrompt, type AddDeviceDeps } from './AddThisDevicePrompt'
import { DevicesError, type CrmDevice } from './web-devices-client'

const status = (over: Partial<ChatNamesStatus> = {}): ChatNamesStatus => ({
  connected: true,
  thisDeviceId: 'home-pc-0001',
  thisComputerName: 'Home PC',
  lastSentAt: null,
  problem: null,
  computers: [],
  chats: [],
  addresses: {},
  ...over
})
const row = (deviceId: string, name = 'Home PC'): CrmDevice => ({
  id: `row-${deviceId}`,
  deviceId,
  name,
  platform: null,
  addedAt: '2026-12-18T10:00:00.000Z',
  chatCount: null,
  mine: true
})

type Spy = ReturnType<typeof vi.fn>
type TestDeps = AddDeviceDeps & {
  readStatus: Spy
  connect: Spy
  makeCode: Spy
  client: { list: Spy; register: Spy }
}

function deps(over: Partial<AddDeviceDeps> = {}): TestDeps {
  let hidden = false
  return {
    signedIn: () => true,
    readStatus: vi.fn(async () => status()),
    connect: vi.fn(async () => status()),
    makeCode: vi.fn(async () => 'code-1'),
    client: {
      list: vi.fn(async () => [] as CrmDevice[]),
      register: vi.fn(async (d: { deviceId: string; name: string }) => row(d.deviceId, d.name))
    },
    notNow: { read: () => hidden, write: () => (hidden = true) },
    ...over
  } as never
}

afterEach(cleanup)

describe('AddThisDevicePrompt', () => {
  it('asks once when this computer is not on the list, prefilled with its name, and adds it', async () => {
    const d = deps()
    render(<AddThisDevicePrompt deps={d} />)
    const name = (await screen.findByDisplayValue('Home PC')) as HTMLInputElement
    expect(screen.getByRole('dialog', { name: 'Add this device' })).toBeTruthy()
    fireEvent.change(name, { target: { value: 'Alex main PC' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    })
    expect(d.client.register).toHaveBeenCalledTimes(1)
    expect(d.client.register).toHaveBeenCalledWith({
      deviceId: 'home-pc-0001',
      name: 'Alex main PC'
    })
    expect(await screen.findByText('This device is added')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(d.client.list).toHaveBeenCalledTimes(1)
  })

  it('shows nothing when the computer is already on the list', async () => {
    const d = deps()
    d.client.list.mockResolvedValue([row('home-pc-0001')])
    render(<AddThisDevicePrompt deps={d} />)
    await waitFor(() => expect(d.client.list).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(d.client.register).not.toHaveBeenCalled()
  })

  it('shows nothing when the CRM list cannot be read', async () => {
    const d = deps()
    d.client.list.mockRejectedValue(new DevicesError('unavailable', 'x'))
    render(<AddThisDevicePrompt deps={d} />)
    await waitFor(() => expect(d.client.list).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Not now closes it and is remembered for the tab, with no request made', async () => {
    const d = deps()
    const first = render(<AddThisDevicePrompt deps={d} />)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(d.client.register).not.toHaveBeenCalled()
    first.unmount()
    d.client.list.mockClear()
    d.readStatus.mockClear()
    render(<AddThisDevicePrompt deps={d} />)
    await act(async () => {})
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(d.readStatus).not.toHaveBeenCalled()
    expect(d.client.list).not.toHaveBeenCalled()
  })

  it('links a computer that is not linked yet, then lists it under the chosen name', async () => {
    const d = deps()
    d.readStatus.mockResolvedValue(status({ connected: false, thisDeviceId: null }))
    d.connect.mockResolvedValue(status())
    render(<AddThisDevicePrompt deps={d} />)
    await screen.findByDisplayValue('Home PC')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    })
    expect(d.makeCode).toHaveBeenCalledTimes(1)
    expect(d.connect).toHaveBeenCalledWith('code-1')
    expect(d.client.register).toHaveBeenCalledWith({ deviceId: 'home-pc-0001', name: 'Home PC' })
    expect(await screen.findByText('This device is added')).toBeTruthy()
  })

  it('after a failed listing a retry does not make another code', async () => {
    const d = deps()
    d.readStatus.mockResolvedValue(status({ connected: false, thisDeviceId: null }))
    d.connect.mockResolvedValue(status())
    d.client.register.mockRejectedValueOnce(new DevicesError('failed', 'x'))
    render(<AddThisDevicePrompt deps={d} />)
    await screen.findByDisplayValue('Home PC')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    })
    expect(await screen.findByRole('alert')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    })
    expect(d.makeCode).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('This device is added')).toBeTruthy()
  })

  it('without a CRM sign-in asks for a code and never asks the CRM list', async () => {
    const d = deps({ signedIn: () => false })
    d.readStatus.mockResolvedValue(status({ connected: false, thisDeviceId: null }))
    d.connect.mockResolvedValue(status({ thisComputerName: 'Laptop' }))
    render(<AddThisDevicePrompt deps={d} />)
    const code = await screen.findByLabelText('One-time code')
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(code, { target: { value: ' abc ' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    })
    expect(d.connect).toHaveBeenCalledWith('abc')
    expect(d.client.list).not.toHaveBeenCalled()
    expect(d.client.register).not.toHaveBeenCalled()
    expect(await screen.findByText('This device is added')).toBeTruthy()
  })

  it('a refused code keeps the form open with a message', async () => {
    const d = deps({ signedIn: () => false })
    d.readStatus.mockResolvedValue(status({ connected: false, thisDeviceId: null }))
    d.connect.mockResolvedValue(status({ connected: false, problem: 'disconnected' }))
    render(<AddThisDevicePrompt deps={d} />)
    fireEvent.change(await screen.findByLabelText('One-time code'), { target: { value: 'bad' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    })
    expect((await screen.findByRole('alert')).textContent).toContain('Check the code')
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('shows nothing when Orca on the computer cannot be reached', async () => {
    const d = deps()
    d.readStatus.mockRejectedValue(new Error('no server'))
    render(<AddThisDevicePrompt deps={d} />)
    await act(async () => {})
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
