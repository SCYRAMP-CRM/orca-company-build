import type { JiraConnectionStatus, JiraSite } from '../../shared/jira/jira-types'
import type { RuntimeStatus } from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { JIRA_AGENT_ACCESS_RUNTIME_CAPABILITY } from '../../shared/jira/jira-agent-capability'
import {
  getMatchingJiraSites,
  JIRA_ISSUE_KEY_PATTERN,
  parseJiraIssueUrl
} from '../../shared/jira/jira-issue-url'
import type { HandlerContext } from '../dispatch/dispatch'
import { getPresentNonBlankStringFlag } from '../arguments/flags'
import { RuntimeClientError } from '../runtime/connection/types'
import type { RuntimeClient } from '../runtime/client'

export function resolveJiraTarget(
  context: HandlerContext,
  input: string,
  options?: { siteFlag?: string }
): Promise<{ site: JiraSite; siteId: string; key: string }>
export function resolveJiraTarget(
  context: HandlerContext
): Promise<{ site: JiraSite; siteId: string }>
export async function resolveJiraTarget(
  context: HandlerContext,
  input?: string,
  options: { siteFlag?: string } = {}
): Promise<{ site: JiraSite; siteId: string; key?: string }> {
  const siteFlag = options.siteFlag ?? 'site'
  return resolveJiraConnection(
    context.client,
    input,
    getPresentNonBlankStringFlag(context.flags, siteFlag),
    siteFlag
  )
}

export async function resolveJiraConnection(
  client: Pick<RuntimeClient, 'call'>,
  input: string | undefined,
  explicit: string | undefined,
  siteFlag?: string
) {
  const parsed = input === undefined ? null : parseJiraIssueUrl(input)
  if (input !== undefined && !parsed && !JIRA_ISSUE_KEY_PATTERN.test(input.trim())) {
    throw new RuntimeClientError('invalid_argument', 'Expected a Jira issue key or browse URL.')
  }
  if (explicit === 'all') {
    throw new RuntimeClientError(
      'invalid_argument',
      siteFlag
        ? `Choose one Jira site ID; --${siteFlag} all is unsupported.`
        : 'Choose one Jira site ID.'
    )
  }
  const runtime = await client.call<RuntimeStatus>('status.get')
  if (!runtime.result.capabilities?.includes(JIRA_AGENT_ACCESS_RUNTIME_CAPABILITY)) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'Update Orca on the execution host to use verified Jira commands.'
    )
  }
  const options = { preflightRuntimeId: runtime._meta.runtimeId }
  const { result: status } = await client.call<JiraConnectionStatus>(
    'jira.status',
    undefined,
    options
  )
  if (status.credentialError) {
    throw new RuntimeClientError(
      'jira_credentials_unavailable',
      siteFlag ? status.credentialError : 'Jira credentials could not be read. Check Orca Settings.'
    )
  }
  const sites = status.sites ?? []
  const matching = parsed ? getMatchingJiraSites(parsed, sites) : sites
  const selected =
    explicit ?? (!parsed && status.selectedSiteId !== 'all' ? status.selectedSiteId : undefined)
  const candidates = selected ? matching.filter((site) => site.id === selected) : matching
  if (candidates.length !== 1) {
    const missing = siteFlag
      ? 'No matching connected Jira site. Check orca jira connection and Orca Jira settings.'
      : 'No connected Jira site matches this selection and issue URL.'
    const ambiguous = siteFlag
      ? `Multiple Jira sites match. Select one with --${siteFlag} using orca jira connection.`
      : 'Multiple connected Jira sites match. Select one by its exact site ID.'
    throw new RuntimeClientError('invalid_argument', candidates.length === 0 ? missing : ambiguous)
  }
  const site = candidates[0]
  return {
    site,
    siteId: site.id,
    options,
    ...(input === undefined ? {} : { key: parsed?.issueKey ?? input.trim().toUpperCase() })
  }
}
