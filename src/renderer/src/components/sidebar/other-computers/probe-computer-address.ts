import { computerOrcaUrl } from '../../../../../shared/chat-names/computer-address'

const PROBE_TIMEOUT_MS = 4_000

/** Does a computer's Orca web page answer at this address? A cross-origin `no-cors` request tells
 *  nothing but whether the server was reached, which is all that is needed; it never reads the page. */
export async function probeComputerAddress(
  address: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    await fetchImpl(computerOrcaUrl(address), {
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal
    })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}
