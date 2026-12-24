import { useCallback, useRef } from 'react'
import { translate } from '@/i18n/i18n'
import { readHostBots } from '@/lib/bot-catalog-snapshot'
import { callBotRpc, type BotOnHost } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import {
  isChatMergeCommand,
  parseChatReduction,
  parseChatTarget
} from '@/components/agents/chat-merge-command'
import { openBotChatMerge } from '@/components/bots/bot-chat-merge'
import type { AgentChatView } from '../../../../../../shared/agents/agents-contract'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { folderIdOfSelector } from '../../../../../../shared/workspace/identity/workspace-scope'
import { nativeChatPendingAttachmentSnapshot } from '../../attachments/chips/native-chat-pending-attachment-cache'
import {
  clearNativeChatComposerDraftIfUnchanged,
  readNativeChatComposerDraft
} from '../../drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '../../drafts/native-chat-draft-scope'
import type { NativeChatStructuredComposerTransport } from '../submit/native-chat-structured-composer-transport'
import type { NativeChatPickerState } from './use-native-chat-picker-state'

/** Satellites share the host's hidden Bots project group. Only the host can identify their Floor. */
function targetFor(
  transport: NativeChatStructuredComposerTransport,
  text: string
): BotOnHost | null {
  if (!isChatMergeCommand(text)) {
    return null
  }
  const hostId =
    transport.runtime === 'local'
      ? LOCAL_EXECUTION_HOST_ID
      : transport.runtimeEnvironmentId && toRuntimeExecutionHostId(transport.runtimeEnvironmentId)
  if (!hostId) {
    return null
  }
  const bots = readHostBots(hostId)
  if (bots.some((bot) => bot.chatSessionId === transport.sessionId)) {
    return { hostId }
  }
  // The draft keeps its owning workspace even as a tab moves between panes or windows.
  const scope = structuredAgentSessionDraftScopeKey(transport.sessionId)
  const owner = readNativeChatComposerDraft(scope).owner
  const workspace = owner?.executionHostId === hostId ? owner.workspaceId : transport.worktreeId
  const folderId = workspace && folderIdOfSelector(workspace)
  if (!folderId || bots.some((bot) => bot.folderWorkspaceId === folderId)) {
    return null
  }
  const state = useAppStore.getState()
  const group = selectFolderWorkspaceOnHost(state, folderId, hostId)?.projectGroupId
  return group &&
    bots.some(
      (bot) =>
        selectFolderWorkspaceOnHost(state, bot.folderWorkspaceId, hostId)?.projectGroupId === group
    )
    ? { hostId }
    : null
}

export function useNativeChatReductionCommand(
  transport: NativeChatStructuredComposerTransport | undefined,
  isPickedSkill: NativeChatPickerState['isPickedSkill'],
  setCaret: (caret: number) => void
) {
  const opening = useRef(false)
  const match = useCallback(
    (draft: string) => (transport && !isPickedSkill(draft) ? targetFor(transport, draft) : null),
    [transport, isPickedSkill]
  )
  const consume = useCallback(
    (draft: string): boolean => {
      const target = match(draft)
      if (!transport || !target) {
        return false
      }
      if (opening.current) {
        return true
      }
      const { sessionId, onError } = transport
      const scope = structuredAgentSessionDraftScopeKey(sessionId)
      const submitted = readNativeChatComposerDraft(scope)
      if (submitted.images.length || nativeChatPendingAttachmentSnapshot(scope).length) {
        onError(
          translate(
            'components.native-chat.composer.commandAttachmentsUnsupported',
            'Remove attachments before using a chat-session command.'
          )
        )
        return true
      }
      const current = transport.capturePresentation()
      opening.current = true
      void callBotRpc<AgentChatView>(target, 'agents.chat.read', { chatId: sessionId, limit: 1 })
        .then((chat) => {
          if (
            !current() ||
            useAppStore.getState().activeModal !== 'none' ||
            submitted.text !== draft ||
            readNativeChatComposerDraft(scope) !== submitted
          ) {
            return
          }
          if (
            chat.chatId !== sessionId ||
            chat.retiredInto ||
            !(
              (chat.role === 'home' && !chat.floorId) ||
              (chat.role === 'lead' && chat.floorId && chat.floorName)
            )
          ) {
            throw new Error('Not an active Home or lead chat.')
          }
          const destination = parseChatTarget(draft)
          const count = parseChatReduction(draft, { floorName: chat.floorName })
          if (count === null && !destination) {
            onError(
              translate(
                'bots.merge.wrongGroup',
                'Open a chat in the group you want to reduce and try again.'
              )
            )
            return
          }
          openBotChatMerge({
            bot: { hostId: target.hostId, id: chat.instanceId, name: chat.instanceName },
            mode: destination ? 'quit' : 'reduce',
            chatId: chat.chatId,
            floorId: chat.floorId ?? undefined,
            floorName: chat.floorName,
            initialCount: count ?? undefined,
            initialDestination: destination ?? undefined
          })
          if (clearNativeChatComposerDraftIfUnchanged(scope, submitted)) {
            setCaret(0)
          }
          onError(null)
        })
        .catch(() => {
          if (current()) {
            onError(
              translate(
                'bots.merge.commandUnavailable',
                'Could not open the merge review. Check that this is an active Home or lead chat.'
              )
            )
          }
        })
        .finally(() => {
          opening.current = false
        })
      return true
    },
    [match, transport, setCaret]
  )
  return { match, consume }
}
