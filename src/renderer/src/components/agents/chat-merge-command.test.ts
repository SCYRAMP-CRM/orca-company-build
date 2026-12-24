import { expect, it } from 'vitest'
import { parseChatReduction, parseChatTarget } from './chat-merge-command'
it('requires a complete merge command in the correct group before opening a review', () => {
  const billing = { floorName: 'Billing' }
  expect(parseChatReduction('merge to one instance', billing)).toBe(1)
  expect(parseChatReduction('Reduce Billing to three lead instances.', billing)).toBe(3)
  expect(parseChatReduction('Merge all my Home chats into one.', {})).toBe(1)
  expect(parseChatReduction('Merge all my Home chats into one.', billing)).toBeNull()
  expect(
    parseChatReduction('Reduce Billing to three lead instances.', { floorName: 'Support' })
  ).toBeNull()
  expect(parseChatReduction('Reduce to 2 chats. And do the work now.', billing)).toBeNull()
  expect(parseChatReduction('What does merge to one instance mean?', billing)).toBeNull()
  expect(parseChatReduction('Merge these files into one')).toBeNull()
  expect(parseChatTarget('Merge this chat into Lead 2 and quit.')).toBe('Lead 2')
  expect(parseChatTarget('Merge this chat into Lead 2')).toBeNull()
})
