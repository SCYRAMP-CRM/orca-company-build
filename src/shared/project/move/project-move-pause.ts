import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

export const FLOOR_MOVE_PAUSE_PROTOCOL = 1

export type FloorMovePauseRequest = { requestId: string; protocol: 1 } & (
  | { phase: 'prepare'; worktreeIds: string[] }
  | { phase: 'persist'; successfulWorktreeIds: string[] }
  | { phase: 'release' }
)

const host = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('self') }),
    z.object({ kind: z.literal('environment'), environmentId: z.string().min(1) })
  ])
)

export const floorMovePauseResponseSchema = lazyZodSchema(() =>
  z.discriminatedUnion('phase', [
    z.object({
      requestId: z.string(),
      protocol: z.literal(FLOOR_MOVE_PAUSE_PROTOCOL),
      phase: z.literal('prepare'),
      targets: z.array(
        z.object({ worktreeId: z.string(), terminalHost: host, chatHosts: z.array(host) })
      )
    }),
    z.object({
      requestId: z.string(),
      protocol: z.literal(FLOOR_MOVE_PAUSE_PROTOCOL),
      phase: z.literal('persist')
    }),
    z.object({
      requestId: z.string(),
      protocol: z.literal(FLOOR_MOVE_PAUSE_PROTOCOL),
      phase: z.literal('error'),
      error: z.string()
    })
  ])
)

export type FloorMovePauseResponse = z.infer<typeof floorMovePauseResponseSchema>
