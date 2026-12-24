import { translate } from '@/i18n/i18n'

type RankChange = {
  save: () => Promise<void>
  restore: () => Promise<void>
  unplacedBot?: boolean
}

// The host accepts one rank per request. Wait for every answer before compensating a partial write.
export async function saveRanks(changes: RankChange[], refresh: () => Promise<unknown>) {
  const results = await Promise.allSettled(changes.map(async (change) => change.save()))
  const failure = results.find((result) => result.status === 'rejected')
  if (!failure) {
    return
  }
  // Missing bot ranks sort ahead of every numeric rank. A partially initialized list
  // needs the original slot of the rejected unplaced row too, since ranks cannot be cleared.
  const partial = results.some((result) => result.status === 'fulfilled')
  const restored = await Promise.allSettled(
    changes.map(async (change, index) => {
      if (results[index]?.status === 'fulfilled' || (partial && change.unplacedBot)) {
        await change.restore()
      }
    })
  )
  const refreshed = await Promise.allSettled([refresh()])
  if ([...restored, ...refreshed].some((result) => result.status === 'rejected')) {
    throw new Error(
      translate(
        'sidebar.rowOrder.partial',
        'Some changes may have been saved. Reconnect and check the order.'
      )
    )
  }
  throw failure.reason
}
