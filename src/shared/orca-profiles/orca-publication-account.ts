import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const PublicationAccountSchema = lazyZodSchema(() =>
  z.strictObject({ userId: z.string().min(1).max(512), orgId: z.string().max(512) })
)

export type PublicationAccount = z.infer<typeof PublicationAccountSchema>

export function assertPublicationAccount(
  expected: PublicationAccount | undefined,
  account: { userId: string; activeOrgId?: string | null } | null | undefined
): void {
  if (
    expected &&
    (expected.userId !== account?.userId || expected.orgId !== (account.activeOrgId ?? ''))
  ) {
    throw new Error('The signed-in Orca account changed before the approved operation.')
  }
}
