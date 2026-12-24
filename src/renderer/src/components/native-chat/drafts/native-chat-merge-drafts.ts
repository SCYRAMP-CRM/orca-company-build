import { translate } from '@/i18n/i18n'
import { basename } from '@/lib/path'
import { nativeChatPendingAttachmentSnapshot } from '../attachments/chips/native-chat-pending-attachment-cache'
import {
  nativeChatPastedTextAdmission,
  resolveNativeChatPastedText
} from '../paste/native-chat-composer-pasted-text-references'
import { hydrateNativeChatComposerDrafts } from './native-chat-composer-draft-load'
import { hasUnsavedNativeChatComposerDraftChange } from './native-chat-composer-draft-memory'
import { nativeChatComposerDraftWriteSettled } from './native-chat-composer-draft-persistence'
import {
  isNativeChatComposerDraftUnsaved,
  readNativeChatComposerDraft
} from './native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from './native-chat-draft-scope'

/** Retiring a tab leaves its original draft in place. Never send it with the handoff. */
export async function preserveNativeMergeDrafts(
  chatIds: readonly string[],
  hostId?: string
): Promise<void> {
  await hydrateNativeChatComposerDrafts()
  const scopes = chatIds.map(structuredAgentSessionDraftScopeKey).filter((scope) => {
    const owner = readNativeChatComposerDraft(scope).owner
    return !hostId || !owner || owner.executionHostId === hostId
  })
  const committed = await Promise.all(scopes.map(nativeChatComposerDraftWriteSettled))
  if (
    committed.includes(false) ||
    scopes.some(
      (scope) =>
        hasUnsavedNativeChatComposerDraftChange(scope) ||
        isNativeChatComposerDraftUnsaved(scope) ||
        nativeChatPendingAttachmentSnapshot(scope).length > 0 ||
        nativeChatPastedTextAdmission(scope)
    )
  ) {
    throw new Error(
      translate(
        'agents.merge.unsavedNativeDraft',
        'A chat has an unsaved draft. Check the draft and try again.'
      )
    )
  }
}

export function readNativeMergeDraft(chatId: string, hostId?: string): string | null {
  const scope = structuredAgentSessionDraftScopeKey(chatId)
  const draft = readNativeChatComposerDraft(scope)
  if (hostId && draft.owner && draft.owner.executionHostId !== hostId) {
    return null
  }
  return (
    [
      resolveNativeChatPastedText(scope, draft.text, true),
      ...draft.images.map((image) => image.unavailableName ?? basename(image.path))
    ]
      .filter(Boolean)
      .join('\n') || null
  )
}
