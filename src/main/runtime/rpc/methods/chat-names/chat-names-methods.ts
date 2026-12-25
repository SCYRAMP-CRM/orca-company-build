import { defineMethod } from '../../core'
import { chatNamesServiceFor, locateChat } from '../../../../chat-names/chat-names-host'
import type {
  ChatNamesSignInAnswer,
  ChatNamesStatus
} from '../../../../../shared/chat-names/chat-names-contract'
import {
  ChatNamesComputerAddressParams,
  ChatNamesConnectParams,
  ChatNamesLocateParams,
  ChatNamesSignInParams
} from '../../../../../shared/rpc-contract/chat-names/chat-names-params'

/** Step 5: connect this computer with a code, and read its copy of the list. The code is never
 *  returned. */
export const CHAT_NAMES_METHODS = [
  defineMethod({
    name: 'chatNames.status',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, { runtime }): Promise<ChatNamesStatus> =>
      chatNamesServiceFor(runtime).status()
  }),
  defineMethod({
    name: 'chatNames.connect',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: ChatNamesConnectParams,
    handler: (params, { runtime }) => chatNamesServiceFor(runtime).connect(params.code)
  }),
  defineMethod({
    name: 'chatNames.signIn',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: ChatNamesSignInParams,
    handler: (params, { runtime }): Promise<ChatNamesSignInAnswer> =>
      chatNamesServiceFor(runtime).signIn(params.username, params.password)
  }),
  defineMethod({
    name: 'chatNames.signOut',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => chatNamesServiceFor(runtime).signOut()
  }),
  defineMethod({
    name: 'chatNames.setComputerAddress',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: ChatNamesComputerAddressParams,
    handler: (params, { runtime }) =>
      chatNamesServiceFor(runtime).setComputerAddress(params.deviceId, params.address)
  }),
  defineMethod({
    name: 'chatNames.locate',
    permission: 'workspace',
    share: 'not-shared',
    params: ChatNamesLocateParams,
    handler: async (params, { runtime }): Promise<{ workspaceId: string | null }> => ({
      workspaceId: (await locateChat(runtime, params.chatId))?.workspaceId ?? null
    })
  }),
  defineMethod({
    name: 'chatNames.disconnect',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => chatNamesServiceFor(runtime).disconnect()
  })
]
