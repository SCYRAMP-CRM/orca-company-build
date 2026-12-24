import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

const id = () => z.string().trim().min(1).max(256)
const viewer = () => z.object({ userId: id(), organizationId: id() }).strict().optional()
export const AgentsQuickAskParams = lazyZodSchema(() =>
  z
    .object({
      instanceId: id(),
      viewer: viewer(),
      retryId: id().optional(),
      followUp: id().optional(),
      text: z.string().trim().min(1).max(20_000),
      requestKey: z.string().trim().min(1).max(200),
      floorId: id().optional(),
      home: z.boolean().optional()
    })
    .strict()
    .refine((input) => !(input.home && input.floorId), { message: 'Choose Home or one Floor.' })
)
export const AgentsQuickListParams = lazyZodSchema(() =>
  z
    .object({
      instanceId: id(),
      viewer: viewer(),
      limit: z.number().int().min(1).max(200).optional(),
      outstanding: z.boolean().optional(),
      cursor: z.string().max(400).optional()
    })
    .strict()
)
export const AgentsQuickStatusParams = lazyZodSchema(() =>
  z
    .object({
      instanceId: id(),
      viewer: viewer(),
      assignmentId: id(),
      source: z.boolean().optional(),
      after: z.string().max(1024).optional()
    })
    .strict()
)
