// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest'
import { hydrateNativeChatComposerDrafts } from './native-chat-composer-draft-load'
import { deleteNativeChatComposerDraftsForTab } from './native-chat-composer-draft-removal'
import {
  createMemoryNativeChatComposerDraftStorage,
  setNativeChatComposerDraftStorageForTests
} from './native-chat-composer-draft-storage'
import { updateNativeChatComposerDraft } from './native-chat-composer-draft-store'
import { clearNativeChatComposerDraftsForTests } from './native-chat-draft-reset'
import { preserveNativeMergeDrafts, readNativeMergeDraft } from './native-chat-merge-drafts'

afterEach(clearNativeChatComposerDraftsForTests)

it('holds retirement on a refused write and recovers a separate source draft after reload', async () => {
  const disk = createMemoryNativeChatComposerDraftStorage()
  setNativeChatComposerDraftStorageForTests(disk)
  await hydrateNativeChatComposerDrafts()
  updateNativeChatComposerDraft(
    'agent-session:lead-2',
    {
      owner: { workspaceId: 'folder:billing', executionHostId: 'runtime:work' },
      text: 'Verify the invoice',
      images: [{ id: 'scan', path: '/receipts/invoice.png' }]
    },
    'deferred'
  )
  disk.refuseWrites = true
  await expect(preserveNativeMergeDrafts(['lead-2'], 'runtime:work')).rejects.toThrow()
  disk.refuseWrites = false
  await preserveNativeMergeDrafts(['lead-2', 'empty'], 'runtime:work')
  deleteNativeChatComposerDraftsForTab('agent-session:lead-2')
  clearNativeChatComposerDraftsForTests()
  setNativeChatComposerDraftStorageForTests(disk)
  await hydrateNativeChatComposerDrafts()
  expect(readNativeMergeDraft('lead-2', 'runtime:work')).toBe('Verify the invoice\ninvoice.png')
  expect(readNativeMergeDraft('lead-2', 'local')).toBeNull()
  expect(readNativeMergeDraft('empty', 'runtime:work')).toBeNull()
})
