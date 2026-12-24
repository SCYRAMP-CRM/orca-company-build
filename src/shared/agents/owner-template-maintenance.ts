import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

// Only the authenticated host command socket handles this verb. It is absent from the RPC catalog.
export const OWNER_TEMPLATE_MAINTENANCE = 'local.ownerTemplates'

export const maintenanceRequest = lazyZodSchema(() => {
  const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:@-]{0,127}$/)
  const name = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .&()'-]{0,79}$/u)
  const target = z.strictObject({
    instanceId: id,
    expectedName: name
  })
  return z
    .strictObject({
      manifest: z.strictObject({
        organizationId: id,
        ownerUserId: id,
        targets: z.array(target).min(1).max(100),
        itemUids: z.array(id).min(1).max(2).optional(),
        registration: z
          .strictObject({
            engine: z.enum(['claude', 'codex', 'opencode']),
            workspaceId: id,
            homeChatId: id,
            createdAt: z.number().int().positive()
          })
          .optional(),
        rename: z
          .strictObject({
            templateId: id,
            previousName: name,
            currentVersion: z.number().int().positive(),
            instanceVersion: z.number().int().positive()
          })
          .optional()
      }),
      action: z.enum([
        'setup',
        'rollback',
        'reconcile-items',
        'register-instance',
        'sync-name',
        'protect-item',
        'index-protected'
      ]),
      review: z.discriminatedUnion('dryRun', [
        z.strictObject({ dryRun: z.literal(true) }),
        z.strictObject({ dryRun: z.literal(false), confirm: z.string().regex(/^[a-f0-9]{64}$/) })
      ])
    })
    .refine(({ action, manifest }) => {
      const { targets, itemUids, registration, rename } = manifest
      if (action === 'setup' || action === 'rollback') {
        return !itemUids && !registration && !rename
      }
      if (targets.length !== 1) {
        return false
      }
      if (action === 'register-instance') {
        return !!registration && !itemUids && !rename
      }
      if (action === 'sync-name') {
        return !!rename && !itemUids && !registration
      }
      if (action === 'protect-item' || action === 'index-protected') {
        return itemUids?.length === 1 && !registration && !rename
      }
      return !!itemUids && new Set(itemUids).size === itemUids.length && !registration && !rename
    })
})

export type MaintenanceRequest = z.infer<typeof maintenanceRequest>
export type MaintenanceResult = {
  action: MaintenanceRequest['action']
  dryRun: boolean
  reviewId?: string
  rows: {
    instanceId: string
    expectedName: string
    engine: string
    change:
      | 'created'
      | 'linked'
      | 'reverted'
      | 'untouched'
      | 'indexed'
      | 'already-indexed'
      | 'protected'
      | 'already-protected'
      | 'registered'
      | 'already-registered'
      | 'renamed'
      | 'already-named'
    itemCount?: number
  }[]
}
