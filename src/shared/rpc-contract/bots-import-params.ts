// Bringing a bot over from another app: what Orca finds on the bot's host, and the bot's plan and summary cards.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BotImportDoneInputSchema, BotImportPlanInputSchema } from '../bots/bot-import-cards'
import { requiredString } from './rpc-param-primitives'

export const ORCA_CONTROL_BOT_IMPORT_SCOPE = 'selected-source.v1' as const

const scopedImportCaller = () => ({
  scope: z.literal(ORCA_CONTROL_BOT_IMPORT_SCOPE).optional(),
  botToken: z.string().min(1).max(200).optional()
})

/** The bots other apps keep on this host. */
export const BotImportSources = lazyZodSchema(() =>
  z.object({ ...scopedImportCaller(), callerSessionId: z.string().min(1).max(200).optional() })
)

export const BotImportPlanCard = lazyZodSchema(() =>
  z.object({
    ...scopedImportCaller(),
    callerSessionId: requiredString("Run this from a bot's chat."),
    plan: BotImportPlanInputSchema
  })
)

export const BotImportDoneCard = lazyZodSchema(() =>
  z.object({
    ...scopedImportCaller(),
    callerSessionId: requiredString("Run this from a bot's chat."),
    done: BotImportDoneInputSchema
  })
)
