import { z } from 'zod'

export type OnlineTailscaleDevice = {
  name: string
  os: string
  isOrcaHost: boolean
}

const tailscaleNode = z.lazy(() =>
  z.object({
    ID: z.string().optional(),
    HostName: z.string().optional(),
    OS: z.string().optional(),
    Online: z.boolean().optional()
  })
)
type TailscaleNode = z.infer<typeof tailscaleNode>
const tailscaleStatus = z.lazy(() =>
  z.object({
    BackendState: z.string(),
    Self: tailscaleNode.optional(),
    Peer: z.record(z.string(), tailscaleNode).optional()
  })
)

function onlineDevice(node: TailscaleNode, isOrcaHost: boolean): OnlineTailscaleDevice | null {
  if (node.Online !== true || typeof node.HostName !== 'string' || !node.HostName.trim()) {
    return null
  }
  return {
    name: node.HostName.trim(),
    os: typeof node.OS === 'string' && node.OS.trim() ? node.OS.trim() : 'Unknown OS',
    isOrcaHost
  }
}

export function onlineTailscaleDevices(raw: unknown): OnlineTailscaleDevice[] {
  const parsed = tailscaleStatus.safeParse(raw)
  if (!parsed.success) {
    throw new Error('Tailscale status is unavailable.')
  }
  if (parsed.data.BackendState !== 'Running') {
    throw new Error('Tailscale is not running on the Orca host.')
  }
  const devices: OnlineTailscaleDevice[] = []
  const seen = new Set<string>()
  const add = (node: TailscaleNode | undefined, key: string, isOrcaHost: boolean): void => {
    if (!node) {
      return
    }
    const device = onlineDevice(node, isOrcaHost)
    const id = typeof node.ID === 'string' && node.ID ? node.ID : key
    if (!device || seen.has(id)) {
      return
    }
    seen.add(id)
    devices.push(device)
  }
  add(parsed.data.Self, 'self', true)
  for (const [key, peer] of Object.entries(parsed.data.Peer ?? {})) {
    add(peer, key, false)
  }
  return devices.sort(
    (a, b) => Number(b.isOrcaHost) - Number(a.isOrcaHost) || a.name.localeCompare(b.name)
  )
}
