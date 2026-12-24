import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

/** The one-time code from the CRM: the key's id, a dot, and its 43-character secret. */
export const ChatNamesConnectParams = lazyZodSchema(() =>
  z.object({
    code: z
      .string()
      .trim()
      .regex(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[A-Za-z0-9_-]{43}$/,
        'That is not a chat names code'
      )
  })
)

/** Where another computer's Orca opens: its id, and a web address (`null` forgets it). */
export const ChatNamesComputerAddressParams = lazyZodSchema(() =>
  z.object({
    deviceId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{3,99}$/),
    address: z.string().trim().min(1).max(300).nullable()
  })
)

/** The chat a link from another computer's list names. */
export const ChatNamesLocateParams = lazyZodSchema(() =>
  z.object({ chatId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{3,99}$/) })
)
