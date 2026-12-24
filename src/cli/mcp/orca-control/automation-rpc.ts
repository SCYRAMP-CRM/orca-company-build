import { z } from 'zod'
import {
  AUTOMATION_BOT_CALLER_RUNTIME_CAPABILITY,
  type AUTOMATION_BOT_CALLER_METHODS
} from '../../../shared/automations/automation-runtime-capabilities'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import {
  type ControlCaller,
  requireControlBotToken,
  requireLocalChat,
  requireUserCaller
} from './control-caller'

const HostStatus = z.object({ capabilities: z.array(z.string()).optional() })

export function automationRpc(client: RuntimeClient, caller: ControlCaller) {
  return <T>(
    method: (typeof AUTOMATION_BOT_CALLER_METHODS)[number],
    params: Record<string, unknown> = {}
  ) => {
    if (caller.principal === 'owner') {
      requireUserCaller(caller)
      return client.call<T>(method, params)
    }
    requireLocalChat(caller, client)
    const guarded = { ...params, botToken: requireControlBotToken(caller) }
    return client.call<T>(method, guarded, {
      requestSelection: {
        paramsForStatus: (raw) => {
          const status = HostStatus.safeParse(raw)
          if (
            !status.success ||
            !status.data.capabilities?.includes(AUTOMATION_BOT_CALLER_RUNTIME_CAPABILITY)
          ) {
            throw new RuntimeClientError(
              'incompatible_runtime',
              'Update the host to use bot-scoped automation tools.'
            )
          }
          return guarded
        }
      }
    })
  }
}
