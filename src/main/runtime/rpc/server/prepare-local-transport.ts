import { stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { RuntimeTransportMetadata } from '../../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import {
  createRuntimeTransportMetadata,
  runtimeSocketDirs,
  sweepOrphanedRuntimeSockets
} from './runtime-rpc-socket-metadata'
import {
  daemonSocketDirIsTrustedAsync,
  ensureDaemonSocketDirAsync
} from '../../../daemon/endpoint/publication/daemon-socket-endpoint-path'

export async function prepareLocalTransport(
  userDataPath: string,
  pid: number,
  platform: NodeJS.Platform,
  runtimeId: string
): Promise<RuntimeTransportMetadata> {
  const transportMeta = createRuntimeTransportMetadata(userDataPath, pid, platform, runtimeId)

  // Verify a relocated dir's owner before anything lists or unlinks inside it.
  if (transportMeta.kind === 'unix') {
    await ensureDaemonSocketDirAsync(transportMeta.endpoint)
  }

  // Sweep sockets orphaned by SIGKILL/OOM; Windows pipes leave no files.
  if (platform !== 'win32') {
    for (const dir of runtimeSocketDirs(userDataPath)) {
      if (
        dir === userDataPath ||
        ((await stat(dir).then(
          () => true,
          () => false
        )) &&
          (await daemonSocketDirIsTrustedAsync(join(dir, basename(transportMeta.endpoint)))))
      ) {
        await sweepOrphanedRuntimeSockets(dir, pid)
      }
    }
  }

  return transportMeta
}
