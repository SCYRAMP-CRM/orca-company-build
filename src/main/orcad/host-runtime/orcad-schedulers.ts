import type { AutomationService } from '../../automations/automation-service'
import type { Store } from '../../persistence/loading-store/store'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { chatNamesServiceFor } from '../../chat-names/chat-names-host'
import { goalSyncServiceFor } from '../../goal-sync/goal-sync-host'
import { startWorkspaceCleanupRunner } from '../../workspaces/cleanup/workspace-cleanup-runner-startup'
import { getWorkspaceCleanupRunner } from '../../workspaces/cleanup/workspace-cleanup-runner-registry'
import { orcadAutomationsKeepHostBusy, startOrcadAutomations } from './orcad-automations'
import type { OrcadUsageClients } from './orcad-usage-service'

/** The host's own background jobs: automation schedules and workspace cleanup rules. */
export function startOrcadSchedulers(
  runtime: OrcaRuntimeService,
  store: Store,
  usage: OrcadUsageClients,
  registerCleanup: (cleanup: () => void) => void
): { automations: AutomationService } {
  const automations = startOrcadAutomations(runtime, store, usage, registerCleanup)
  const cleanupRunner = startWorkspaceCleanupRunner(runtime, store)
  registerCleanup(() => cleanupRunner?.stop())
  // Sends nothing until this computer is connected with a code.
  const chatNames = chatNamesServiceFor(runtime)
  chatNames.start()
  registerCleanup(() => chatNames.stop())
  // Sends no issue until the owner turns it on for the connected CRM.
  const goalSync = goalSyncServiceFor(runtime)
  goalSync.start()
  registerCleanup(() => goalSync.stop())
  return { automations }
}

/** A cleanup run mid-removal must finish before idle exit, like a pending automation run. */
export function orcadSchedulersKeepHostBusy(runtime: OrcaRuntimeService, store: Store): boolean {
  return (
    orcadAutomationsKeepHostBusy(store) || getWorkspaceCleanupRunner(runtime)?.isRunning() === true
  )
}
