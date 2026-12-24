import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { botItemsStoreFile } from '../bots/bot-items-input'
import { chatNamesCrmUrl } from '../chat-names/chat-names-crm'
import { readChatNamesState } from '../chat-names/chat-names-state-file'
import { computerName, readOrCreateComputerId } from '../chat-names/computer-identity'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { GoalSyncItems } from './goal-sync-items'
import { GoalSyncService } from './goal-sync-service'

const services = new WeakMap<OrcaRuntimeService, GoalSyncService>()

/** This host's one issue-sync service. */
export function goalSyncServiceFor(runtime: OrcaRuntimeService): GoalSyncService {
  let service = services.get(runtime)
  if (!service) {
    const userData = (): string => getAppEnvironment().getPath('userData')
    service = new GoalSyncService({
      userDataPath: userData,
      items: new GoalSyncItems(() => botItemsStoreFile(getProfileUserDataPath())),
      // The same code chat names uses: one "Connect this computer" for both.
      code: async () => {
        const state = await readChatNamesState(userData())
        return state && state.problem !== 'disconnected' ? state.code : null
      },
      crmUrl: chatNamesCrmUrl,
      computer: async () => ({
        deviceId: await readOrCreateComputerId(userData()),
        computerName: computerName()
      }),
      botNames: () => new Map(runtime.bots.list().map((bot) => [bot.id, bot.name]))
    })
    services.set(runtime, service)
  }
  return service
}
