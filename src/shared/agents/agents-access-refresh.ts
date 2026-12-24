/** Only the host can distinguish an in-progress access change from an unavailable store. */
export const AGENTS_ACCESS_REFRESH = 'agents_access_refresh'

export function agentReadAccess(error: unknown): 'refreshing' | 'denied' | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) {
    return
  }
  if (error.code === 'forbidden' || error.code === 'revoked' || error.code === 'unauthenticated') {
    return 'denied'
  }
  if (error.code !== 'unavailable') {
    return
  }
  // Stream errors are raw failures. One-shot RPCs wrap the same failure in response.error.
  const response = 'response' in error ? error.response : null
  const failure =
    response && typeof response === 'object' && 'error' in response ? response.error : error
  if (
    !failure ||
    typeof failure !== 'object' ||
    !('code' in failure) ||
    failure.code !== 'unavailable' ||
    !('data' in failure)
  ) {
    return
  }
  const data = failure.data
  if (
    data &&
    typeof data === 'object' &&
    'reason' in data &&
    data.reason === AGENTS_ACCESS_REFRESH
  ) {
    return 'refreshing'
  }
  return undefined
}
