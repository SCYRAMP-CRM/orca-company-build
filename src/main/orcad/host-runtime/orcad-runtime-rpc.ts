import { OrcaRuntimeRpcServer } from '../../runtime/rpc/server/runtime-rpc'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { OrcadOptions } from '../serve-startup/orcad-start-contract'
import { orcadCandidateUncommitted } from '../host-lifecycle/orcad-supervisor-channel'
import { resolveOrcadWebClientRoot } from '../serve-startup/orcad-command-arguments'
import {
  clearDesktopRuntimeFallbackPort,
  orcadWsPortOptions
} from '../serve-startup/orcad-ws-port-policy'

export function createOrcadRuntimeRpcServer(
  runtime: OrcaRuntimeService,
  userDataPath: string,
  options: OrcadOptions,
  bindHost: string,
  onRemoteRuntimeClientReady?: () => void
): OrcaRuntimeRpcServer {
  clearDesktopRuntimeFallbackPort(userDataPath)
  const webClientRoot = resolveOrcadWebClientRoot(options.webClientRoot)
  const candidateFenced = orcadCandidateUncommitted()
  return new OrcaRuntimeRpcServer({
    runtime,
    userDataPath,
    enableWebSocket: true,
    fenceUntilCommitted: candidateFenced,
    // Pin operator exposure across restarts; pairing must not silently widen a loopback bind.
    pinnedBindHost: bindHost,
    onRemoteRuntimeClientReady: onRemoteRuntimeClientReady && {
      notify: onRemoteRuntimeClientReady,
      includeForwardedPairings: Boolean(options.pairingAddress)
    },
    serveNetworkSources: {
      allowPublic: options.allowPublic === true,
      refusePublic: options.refusePublic === true,
      pairingAddress: options.pairingAddress ?? null
    },
    webClient: webClientRoot
      ? {
          root: webClientRoot,
          handleRequest:
            !candidateFenced && bindHost === '127.0.0.1'
              ? options.laptopUpdateRequestHandler
              : undefined
        }
      : undefined,
    ...orcadWsPortOptions(options.port)
  })
}
