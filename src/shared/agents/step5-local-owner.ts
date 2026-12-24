import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const STEP5_LOCAL_OWNER = 'local.step5Owner'
export const ownerReviewRequest = lazyZodSchema(() =>
  z.strictObject({
    action: z.enum(['bind', 'revoke']),
    confirm: z.string().uuid().optional()
  })
)

export type OwnerReview = {
  action: 'bind' | 'revoke'
  reviewId?: string
  installationId: string
  runtimeId: string
  userId: string
  orgId: string
  ownerLogin: string
  ownerCrmUserId: string
  ownerOrganizationId: string
}
