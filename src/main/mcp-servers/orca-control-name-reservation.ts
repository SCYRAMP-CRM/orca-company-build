import type { BotToolServer } from '../../shared/bot-tools'
import { ORCA_CONTROL_NAME } from './orca-control-server'

export function withoutCustomControl<T>(
  rows: readonly T[],
  control: BotToolServer | null,
  nameOf: (row: T) => string
): readonly T[] {
  if (!control || !rows.some((row) => nameOf(row) === ORCA_CONTROL_NAME)) {
    return rows
  }
  console.warn(
    '[mcp-servers] A configured server named orca-control is saved but cannot launch under Orca’s reserved first-party name; rename the custom server to use it.'
  )
  return rows.filter((row) => nameOf(row) !== ORCA_CONTROL_NAME)
}

export function controlOnlyHost(control: BotToolServer | null, folder: string) {
  return { folder, servers: control ? [control] : [] }
}
