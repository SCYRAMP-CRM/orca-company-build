import {
  STEP5_LOCAL_OWNER,
  ownerReviewRequest,
  type OwnerReview
} from '../../shared/agents/step5-local-owner'
import type { CommandHandler } from '../dispatch/dispatch'
import { rejectRemoteSelectionFlags } from '../dispatch/remote-selection-flag-rejection'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'

export const STEP5_OWNER_HANDLERS: Record<string, CommandHandler> = {
  'serve step5-owner': async ({ client, flags, json }) => {
    rejectRemoteSelectionFlags(flags, 'local owner review.')
    if (
      client.isRemote ||
      process.env.ORCA_PAIRING_CODE ||
      process.env.ORCA_REMOTE_PAIRING ||
      process.env.ORCA_ENVIRONMENT
    ) {
      throw new RuntimeClientError('forbidden', 'Use the local owner command.')
    }
    const input = ownerReviewRequest.safeParse({
      action: flags.get('action'),
      confirm: flags.get('confirm')
    })
    if (!input.success || (flags.get('dry-run') === true) === flags.has('confirm')) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Choose bind or revoke with exactly one of --dry-run or --confirm <review-id>.'
      )
    }
    const reply = await client.call<OwnerReview>(STEP5_LOCAL_OWNER, input.data, {
      timeoutMs: 15000
    })
    printResult(reply, json, (r) =>
      [
        r.reviewId
          ? 'Dry run. Verify the exact account, organization and host.'
          : 'Owner review applied.',
        `Action ${r.action}`,
        `Local installation ${r.installationId}`,
        `Runtime ${r.runtimeId}`,
        `Orca owner ${r.userId}`,
        `Orca organization ${r.orgId}`,
        `Private ingress ${r.ownerLogin}`,
        `CRM user ${r.ownerCrmUserId}`,
        `CRM organization ${r.ownerOrganizationId}`,
        ...(r.reviewId ? [`Review ID ${r.reviewId} valid for 60 seconds.`] : [])
      ].join('\n')
    )
  }
}
