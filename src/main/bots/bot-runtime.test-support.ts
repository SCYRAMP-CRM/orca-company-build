import { closeAgentsServices } from '../agents/agents-host'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { closeOrchestrationReader } from '../runtime/orchestration/db/reader-worker/orchestration-reader-client'
import { inProcessBotsDbWorkerClient } from './bot-work-worker.test-fixture'
import { closeBotsDbStores } from './db-worker/bots-db-worker-entry'

/** A real runtime with the bots DB request handler in process. Each profile's SQLite handles
 *  must be closed before Windows can remove its directory, including those of a prior runtime. */
export class TestBotsRuntime extends OrcaRuntimeService {
  protected override createBotsDbWorkerClient() {
    return inProcessBotsDbWorkerClient()
  }

  closeRuntimeStores(): void {
    for (const stop of this.stopSettingsChangeSources) {
      stop()
    }
    this.botChangeNotices.dispose()
    this.botItems.dispose()
    this['botsDb'].dispose()
    this.stopRestoredMailRedrive()
    this._orchestrationDb?.close()
    this._orchestrationDb = null
  }
}

export async function closeTestBotStores(runtimes: Iterable<TestBotsRuntime>): Promise<void> {
  for (const runtime of runtimes) {
    runtime.closeRuntimeStores()
  }
  await Promise.all([closeOrchestrationReader(), closeAgentsServices()])
  closeBotsDbStores()
}
