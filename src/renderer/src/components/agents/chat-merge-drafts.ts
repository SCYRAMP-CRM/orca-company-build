import type { ChatMergePanelProps } from './chat-merge-model'
import { chatDraftKey, readChatDraft } from './agents-chat-model'

type DraftAccess = Pick<
  ChatMergePanelProps,
  'nativeDrafts' | 'nativeHostId' | 'call' | 'instanceId'
>
const prefix = 'orca-merged-draft-v1:'

function savedKey(instanceId: string, userId: string, orgId: string, id: string): string {
  return prefix + JSON.stringify([instanceId, userId, orgId, id])
}

/** Do not clear a composer's own draft or write its text into the model prompt. */
export async function preserveDrafts(access: DraftAccess, ids: readonly string[]): Promise<void> {
  if (access.nativeDrafts !== false) {
    const { preserveNativeMergeDrafts } =
      await import('../native-chat/drafts/native-chat-merge-drafts')
    await preserveNativeMergeDrafts(ids, access.nativeHostId)
    return
  }
  const { userId, organizationId } = await access.call('agents.whoami', undefined)
  for (const id of ids) {
    const text = window.sessionStorage.getItem(chatDraftKey(userId, id))
    const key = savedKey(access.instanceId, userId, organizationId, id)
    if (!text) {
      continue
    }
    window.localStorage.setItem(key, text)
    if (window.localStorage.getItem(key) !== text) {
      throw new Error('Unable to preserve a draft on this device.')
    }
  }
}

export async function originalDraft(access: DraftAccess, id: string): Promise<string | null> {
  if (access.nativeDrafts !== false) {
    const { hydrateNativeChatComposerDrafts } =
      await import('../native-chat/drafts/native-chat-composer-draft-load')
    const { readNativeMergeDraft } = await import('../native-chat/drafts/native-chat-merge-drafts')
    await hydrateNativeChatComposerDrafts()
    return readNativeMergeDraft(id, access.nativeHostId)
  }
  const { userId, organizationId } = await access.call('agents.whoami', undefined)
  return (
    readChatDraft(chatDraftKey(userId, id)) ||
    window.localStorage.getItem(savedKey(access.instanceId, userId, organizationId, id))
  )
}
