// Where this web client has no SamCRM built in (Orca Build), this computer's server may add the screen from files
// kept outside the release. Without an answer, Orca's own CRM page stays.
import { useCallback, useEffect, useState } from 'react'
import { crmBrowserGateEnabled } from './crm-profile-store'
import { samCrmEnabled } from './sam-crm-route'

const PROBE_TIMEOUT_MS = 2500

export function localSamCrmOrigin(location: Pick<Location, 'protocol' | 'origin'>): string | null {
  return location.protocol === 'https:' && !samCrmEnabled() && !crmBrowserGateEnabled()
    ? location.origin
    : null
}

export async function probeLocalSamCrm(
  origin: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  try {
    const response = await fetchImpl(`${origin}/orca-samcrm/ready`, {
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    })
    return response.ok && (await response.json())?.ok === true
  } catch {
    return false
  }
}

export type LocalSamCrm =
  | { status: 'off' | 'checking' }
  | { status: 'ready'; origin: string; lost: () => void }

/** Asks again every time the CRM page is opened, so a screen switched off gives Orca's page back. */
export function useLocalSamCrm(active: boolean): LocalSamCrm {
  const origin = active ? localSamCrmOrigin(window.location) : null
  const [answer, setAnswer] = useState<boolean | null>(null)
  useEffect(() => {
    if (!origin) {
      return
    }
    let current = true
    void probeLocalSamCrm(origin).then((ready) => {
      if (current) {
        setAnswer(ready)
      }
    })
    return () => {
      current = false
      setAnswer(null)
    }
  }, [origin])
  const lost = useCallback(() => setAnswer(false), [])
  if (!origin || answer === false) {
    return { status: 'off' }
  }
  return answer ? { status: 'ready', origin, lost } : { status: 'checking' }
}
