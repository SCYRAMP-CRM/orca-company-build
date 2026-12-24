// COMPAT(wsl-bridge): removed when WSL runs as an orcad host.
import type { FloorAgentSkillRuntime } from '@/lib/skills/runtime/project-skill-runtime'

export type OnboardingFeatureSetupRuntimeContext = {
  agentRuntime?: FloorAgentSkillRuntime
  installDisabledReason: string | null
  terminalShellOverride?: string
}

export function getOnboardingFeatureSetupAgentRuntime(
  context: OnboardingFeatureSetupRuntimeContext
): FloorAgentSkillRuntime | undefined {
  return context.installDisabledReason ? undefined : context.agentRuntime
}
