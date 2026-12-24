import { expect, it } from 'vitest'
import { chatIdFromLocation } from './open-chat-from-link'

it('takes an Orca session id from the link and nothing else', () => {
  const id = '3f2b8a52-9c1e-4d3a-8b7e-1a2b3c4d5e6f'
  expect(chatIdFromLocation(`?openChat=${id}`)).toBe(id)
  expect(chatIdFromLocation(`?x=1&openChat=${id}`)).toBe(id)
  expect(chatIdFromLocation('')).toBeNull()
  expect(chatIdFromLocation('?openChat=')).toBeNull()
  expect(chatIdFromLocation('?openChat=../../etc/passwd')).toBeNull()
  expect(chatIdFromLocation('?openChat=term_1234')).toBeNull()
})
