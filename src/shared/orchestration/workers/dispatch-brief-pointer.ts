// Bounded scan covers the single-line pointer plus an optional same-line sandbox hint and pasted_content wrappers.
const BRIEF_POINTER_SCAN_LIMIT = 1024
const BRIEF_POINTER_RE =
  /^\s*(?:<pasted_content[^>]{0,64}>\s*)*You are a worker started by Orca, the multi-agent IDE you are running in\. (?:Use the native Orca MCP dispatch brief tool for (ctx_[A-Za-z0-9_-]+)|Get your task from Orca by running `?(?:orca(?:-dev|-ide)?)\s+orchestration\s+brief\s+--dispatch\s+(ctx_[A-Za-z0-9_-]+)`?)(?:,\s+then follow it\.?)?(?:[ \t]+[^\r\n]+)?(?:\s*<\/pasted_content>)*\s*$/

/** Single-line Windows worker pointer that fits both launch arguments and a pasted turn. */
export function buildWindowsDispatchBriefPointer(dispatchId: string): string {
  return `You are a worker started by Orca, the multi-agent IDE you are running in. Use the native Orca MCP dispatch brief tool for ${dispatchId}, then follow it.`
}

/** Extract the Dispatch ID from a brief-pointer prompt, or null for other prompts. */
export function getOrcaDispatchBriefPointerDispatchId(prompt: string): string | null {
  const match = BRIEF_POINTER_RE.exec(prompt.slice(0, BRIEF_POINTER_SCAN_LIMIT))
  return match?.[1] ?? match?.[2] ?? null
}
