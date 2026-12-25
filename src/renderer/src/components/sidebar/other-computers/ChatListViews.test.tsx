// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatNamesStatus } from '../../../../../shared/chat-names/chat-names-contract'
import type { OtherComputerChat } from '../../../../../shared/chat-names/other-computer-chats'
import type { OtherComputerChatsModel } from './use-other-computer-chats'

const model: { current: OtherComputerChatsModel } = {
  current: { ready: true, connected: true, chats: [], computers: [], saveAddress: vi.fn() }
}
vi.mock('./use-other-computer-chats', () => ({ useOtherComputerChats: () => model.current }))
vi.mock('@/app-shell/platform/web-client-location', () => ({ isWebClientLocation: () => true }))
const status: ChatNamesStatus = {
  connected: true,
  thisDeviceId: 'pc',
  thisComputerName: 'EXAMPLE-PC',
  lastSentAt: null,
  problem: null,
  computers: [],
  chats: [],
  addresses: {}
}
const crm = vi.hoisted(() => ({ signIn: vi.fn(), signOut: vi.fn(), apply: vi.fn() }))
vi.mock('@/web/routes/web-chat-names-client', () => ({
  signInToCrm: crm.signIn,
  signOutOfCrm: crm.signOut
}))
vi.mock('./chat-names-store', () => ({
  applyChatNamesStatus: crm.apply,
  useChatNamesStatus: () => status,
  useThisComputerName: () => 'EXAMPLE-PC'
}))

import { ChatListViewHead, ChatListViewTail, CrmSidebarBlock } from './ChatListViews'
import { DeviceTag } from './DeviceTag'
import { RemoteChatNotice } from './RemoteChatNotice'
import { resetChatListViewForTest, setChatListView } from './chat-list-view-store'

const found = (root: ParentNode, selector: string): HTMLElement => {
  const element = root.querySelector(selector)
  if (!(element instanceof HTMLElement)) {
    throw new Error(`nothing matches ${selector}`)
  }
  return element
}

const chat = (
  chatId: string,
  floorName: string | null,
  state: OtherComputerChat['state'] = 'open'
): OtherComputerChat => ({
  key: `lap:${chatId}`,
  chatId,
  chatName: `Chat ${chatId}`,
  workspaceName: 'ws',
  projectName: floorName,
  deviceId: 'lap',
  computerName: 'LAPTOP',
  lastActiveAt: '2026-12-17T08:00:00.000Z',
  state,
  address: state === 'open' ? 'https://lap.ts.net:16788' : null
})

const laptop = (state: OtherComputerChat['state'] = 'open') => ({
  deviceId: 'lap',
  computerName: 'LAPTOP',
  address: state === 'open' ? 'https://lap.ts.net:16788' : null,
  state,
  lastSyncAt: null
})

beforeEach(() => {
  window.localStorage.clear()
  resetChatListViewForTest()
  model.current = { ready: true, connected: true, chats: [], computers: [], saveAddress: vi.fn() }
})
afterEach(() => {
  cleanup()
  delete status.signIn
  vi.clearAllMocks()
})

it('starts on Floors with no computers block and remembers a change in this browser', () => {
  model.current = { ...model.current, chats: [chat('a', 'App')], computers: [laptop()] }
  render(<ChatListViewHead />)
  const floors = screen.getByRole('radio', { name: 'Floors' })
  expect(floors.getAttribute('aria-checked')).toBe('true')
  expect(document.querySelector('[data-other-computers]')).toBeNull()
  expect(document.querySelector('[data-device-section]')).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'Devices' }))
  expect(window.localStorage.getItem('orca.web.chatListView')).toBe('devices')
  expect(document.querySelector('[data-other-computers]')).toBeNull()
  expect(document.querySelector('[data-device-section="this-pc"]')?.textContent).toContain(
    'EXAMPLE-PC'
  )
})

it('reads the stored choice, and a wrong stored value as Floors', () => {
  window.localStorage.setItem('orca.web.chatListView', 'devices')
  render(<ChatListViewHead />)
  expect(screen.getByRole('radio', { name: 'Devices' }).getAttribute('aria-checked')).toBe('true')
  cleanup()
  window.localStorage.setItem('orca.web.chatListView', 'nonsense')
  resetChatListViewForTest()
  render(<ChatListViewHead />)
  expect(screen.getByRole('radio', { name: 'Floors' }).getAttribute('aria-checked')).toBe('true')
})

it('works when the browser refuses storage', () => {
  const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  render(<ChatListViewHead />)
  fireEvent.click(screen.getByRole('radio', { name: 'Devices' }))
  expect(screen.getByRole('radio', { name: 'Devices' }).getAttribute('aria-checked')).toBe('true')
  get.mockRestore()
  set.mockRestore()
})

it('keeps the floor and unassigned thread links distinct in Devices', () => {
  setChatListView('devices')
  model.current = {
    ...model.current,
    chats: [chat('a', 'no-project-name'), chat('b', null)],
    computers: [laptop()]
  }
  render(<ChatListViewTail />)
  const device = found(document, '[data-device-section="lap"]')
  expect(device.textContent).toContain('LAPTOP')
  expect(within(device).getByText('no-project-name')).toBeTruthy()
  expect(within(device).getByText('No floor name')).toBeTruthy()
  const row = found(device, '[data-device-project="no-project-name"] [data-other-computer-chat]')
  const unnamed = found(device, '[data-device-project=""] [data-other-computer-chat]')
  expect(unnamed.getAttribute('href')).toBe('https://lap.ts.net:16788/orca?openChat=b')
  expect(row.getAttribute('href')).toBe('https://lap.ts.net:16788/orca?openChat=a')
  // The device name stays on every thread in this view too.
  expect(device.querySelector('[data-other-computer-tag]')?.textContent).toBe('LAPTOP')
})

it('shows nothing in the tail in the Floors view', () => {
  model.current = { ...model.current, chats: [chat('a', 'App')], computers: [laptop()] }
  expect(render(<ChatListViewTail />).container.innerHTML).toBe('')
})

it('keeps an offline computer greyed, not a link, in the Devices view', () => {
  setChatListView('devices')
  model.current = {
    ...model.current,
    chats: [chat('a', 'App', 'offline')],
    computers: [laptop('offline')]
  }
  render(<ChatListViewTail />)
  const row = found(document, '[data-other-computer-chat]')
  expect(row.tagName).toBe('BUTTON')
  expect(row.getAttribute('href')).toBeNull()
  expect(row.textContent).toContain('Chat a')
  render(<RemoteChatNotice />)
  fireEvent.click(row)
  expect(screen.getByRole('status').textContent).toBe(
    'This chat is on LAPTOP. It cannot be used until Headscale is on.'
  )
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('status')).toBeNull()
})

it('says to connect when this computer has no code', () => {
  setChatListView('devices')
  model.current = { ...model.current, connected: false }
  render(<ChatListViewTail />)
  expect(screen.getByText(/Connect this computer to see the chats/)).toBeTruthy()
})

it('lets a device be folded and its address saved from the device header', () => {
  setChatListView('devices')
  const saveAddress = vi.fn().mockResolvedValue(true)
  model.current = {
    ...model.current,
    saveAddress,
    chats: [chat('a', 'App')],
    computers: [laptop()]
  }
  render(<ChatListViewTail />)
  fireEvent.click(screen.getByRole('button', { name: 'LAPTOP' }))
  expect(document.querySelector('[data-other-computer-chat]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Address' }))
  fireEvent.change(screen.getByLabelText('Address of LAPTOP'), {
    target: { value: 'https://lap.ts.net:16788' }
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save address' }))
  expect(saveAddress).toHaveBeenCalledWith('lap', 'https://lap.ts.net:16788')
})

it('keeps the device line under this computer’s own threads in the Devices view too', () => {
  setChatListView('devices')
  expect(render(<DeviceTag />).container.querySelector('[data-device-tag]')).not.toBeNull()
})

it('signs in to the CRM from the sidebar and forgets the password', async () => {
  status.signIn = { name: null }
  model.current = { ...model.current, connected: false }
  crm.signIn.mockResolvedValue({ failure: 'wrong', status })
  render(<CrmSidebarBlock />)
  const password = screen.getByLabelText<HTMLInputElement>('CRM password')
  fireEvent.change(screen.getByLabelText('CRM username or email'), {
    target: { value: ' made-up ' }
  })
  fireEvent.change(password, { target: { value: 'made-up-pass' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(crm.signIn).toHaveBeenCalledWith('made-up', 'made-up-pass')
  expect(password.value).toBe('')
  expect(screen.queryByText(/Connect this computer/)).toBeNull()
  expect(document.querySelector('a[href*="page=chats"]')).toBeNull()
})

it('keeps the sign-in block to the account and each computer’s address, and signs out', () => {
  status.signIn = { name: 'Made Up' }
  crm.signOut.mockResolvedValue(status)
  model.current = { ...model.current, chats: [chat('a', 'App')], computers: [laptop()] }
  render(<CrmSidebarBlock />)
  expect(screen.getByText(/Signed in to the CRM as Made Up/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Address' })).toBeTruthy()
  expect(document.querySelector('[data-other-computer-chat]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(crm.signOut).toHaveBeenCalledTimes(1)
})

it('shows a signed-in person each other computer by Floor, workspace and chat under Devices', () => {
  status.signIn = { name: 'Made Up' }
  setChatListView('devices')
  model.current = {
    ...model.current,
    chats: [chat('a', 'App'), chat('b', 'Bots')],
    computers: [laptop()]
  }
  render(<ChatListViewTail />)
  const device = found(document, '[data-device-section="lap"]')
  const workspace = found(device, '[data-device-project="App"] [data-device-workspace="ws"]')
  expect(found(workspace, '[data-other-computer-chat]').getAttribute('href')).toBe(
    'https://lap.ts.net:16788/orca?openChat=a'
  )
  // The agent's chat belongs to the Agents tab, not to a Floor.
  expect(device.querySelector('[data-device-project="Bots"]')).toBeNull()
  expect(document.querySelector('[data-crm-account]')).toBeNull()
})

it('has one CRM block, at the foot of the sidebar, only for an Orca with a sign-in', () => {
  expect(render(<CrmSidebarBlock />).container.innerHTML).toBe('')
})

it.each([
  ['this-account', /sends its chat and Floor names to this account/],
  ['by-code', /linked by a code and keeps sending/],
  ['other-account', /nothing is sent from it for yours/]
] as const)('says what a signed-in computer sends: %s', (sending, words) => {
  status.signIn = { name: 'Made Up', sending }
  render(<CrmSidebarBlock />)

  expect(screen.getByText(words)).toBeTruthy()
})

it('says before the sign-in that this computer will then send its names', () => {
  status.signIn = { name: null }
  render(<CrmSidebarBlock />)

  expect(screen.getByText(/then sends its chat and Floor names, never chat text/)).toBeTruthy()
})

it('says when a signed-in computer has stopped sending', () => {
  status.signIn = { name: 'Made Up', sending: 'this-account' }
  status.problem = 'disconnected'
  render(<CrmSidebarBlock />)

  expect(screen.getByRole('alert').textContent).toContain('no longer takes names')
  status.problem = null
})
