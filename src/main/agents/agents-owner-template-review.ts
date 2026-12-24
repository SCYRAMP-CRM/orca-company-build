import { createHash } from 'node:crypto'
import {
  maintenanceRequest,
  type MaintenanceRequest
} from '../../shared/agents/owner-template-maintenance'
import type { AgentTemplateContent } from '../../shared/agents/agents-contract'
import type { AgentActor } from './agents-ports'
import type { AgentsUsers } from './agents-users'
import type { AgentsRepository } from './agents-repository'
import type { OwnerTemplateTarget } from './agents-owner-templates'
import { AgentsError } from './agents-error'

export function ownerRequest(users: AgentsUsers, input: unknown) {
  const parsed = maintenanceRequest.safeParse(input)
  if (!parsed.success) {
    throw new AgentsError('invalid_argument', 'Invalid template maintenance request.')
  }
  const owner = users.ownerActor()
  if (
    !owner ||
    owner.orgId !== parsed.data.manifest.organizationId ||
    owner.userId !== parsed.data.manifest.ownerUserId
  ) {
    throw new AgentsError('forbidden', 'The existing host owner and organization must match.')
  }
  return { owner, request: parsed.data }
}

export function reviewOwnerTemplates(
  repo: AgentsRepository,
  actor: AgentActor,
  targets: readonly OwnerTemplateTarget[],
  mode: MaintenanceRequest['action'],
  initialContent: AgentTemplateContent,
  review?: MaintenanceRequest['review']
) {
  const dryRun = review?.dryRun === true
  if (
    review &&
    repo.db.prepare("SELECT count(*) AS n FROM agents_user WHERE role = 'owner'").get()?.n !== 1
  ) {
    throw new AgentsError('forbidden', 'A single existing owner is required.')
  }
  const bots = targets.map(({ instanceId, expectedName }) => {
    const bot = repo.ports.bots.get(instanceId)
    if (
      !bot ||
      bot.id !== instanceId ||
      bot.name !== expectedName ||
      (bot.agent !== 'claude' &&
        bot.agent !== 'codex' &&
        (bot.agent !== 'opencode' || mode === 'reconcile-items'))
    ) {
      throw new AgentsError(
        'template_changed',
        'The selected instance or its template needs review.'
      )
    }
    return bot
  })
  // Pin the review to the reusable inputs, allowing retries after a committed reply is lost.
  const reviewId = createHash('sha256')
    .update(
      JSON.stringify([
        'owner-templates-v1',
        actor.orgId,
        actor.userId,
        mode,
        initialContent,
        bots.map((bot) => [bot.id, bot.name, bot.agent, bot.createdAt])
      ])
    )
    .digest('hex')
  if (review && !review.dryRun && review.confirm !== reviewId) {
    throw new AgentsError(
      'template_changed',
      'Run a new dry run and review the selected instances.'
    )
  }

  return { dryRun, bots, reviewId }
}
