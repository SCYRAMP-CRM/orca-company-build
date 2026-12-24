import {
  floorSpelledReply,
  isFloorMethodName,
  legacySpelledParams,
  legacyFloorMethodName
} from '../../../shared/floor/floor-rpc-compat'
import type { RpcRequest, RpcResponse } from './core'

export type FloorAliasedRequest = {
  request: RpcRequest
  /** The Floor method name the caller used, when it did not use the registered Project name. */
  floorMethod: string | null
  /** Set when the call spells one floor two ways that disagree; the call must not run. */
  conflict?: string
}

/** `floor.*` calls run the registered `project.*` method, so one handler, permission and share rule serves both names. */
export function resolveFloorRpcRequest(request: RpcRequest): FloorAliasedRequest {
  if (!isFloorMethodName(request.method)) {
    return { request, floorMethod: null }
  }
  try {
    const aliased: RpcRequest = {
      ...request,
      method: legacyFloorMethodName(request.method),
      ...(request.params === undefined ? {} : { params: legacySpelledParams(request.params) })
    }
    return { request: aliased, floorMethod: request.method }
  } catch (error) {
    return {
      request,
      floorMethod: request.method,
      conflict: error instanceof Error ? error.message : String(error)
    }
  }
}

export function floorSpelledResponse(floorMethod: string, response: RpcResponse): RpcResponse {
  return response.ok
    ? { ...response, result: floorSpelledReply(floorMethod, response.result) }
    : response
}
