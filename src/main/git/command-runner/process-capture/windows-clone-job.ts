import { basename } from 'node:path'
import type { LaunchedProcess, ProcessSpec } from '@orca/process-host/process-spec'
import { windowsJobObjectApi } from '../../../windows/windows-job-object'
import { spawnSuspendedChildInJob } from '../../../windows/windows-job-suspended-child'

/** A cancelled clone may be removed only after Git AND its helpers have stopped.
 * Bind this exact child to a private non-breakaway job before it runs. This
 * keeps the tree verifiable when Windows cannot enumerate it through WMI.
 */
export function launchWindowsClone(spec: ProcessSpec): LaunchedProcess | null {
  if (
    process.platform !== 'win32' ||
    !!process.versions.bun ||
    spec.terminationBarrier !== 'wait-for-posix-group' ||
    !/^git(?:\.exe)?$/i.test(basename(spec.program)) ||
    spec.args?.at(-4) !== 'clone' ||
    spec.args.at(-3) !== '--'
  ) {
    return null
  }
  const api = windowsJobObjectApi()
  if (!api?.spawnSuspendedInJob) {
    return null
  }
  const job = api.createKillOnCloseJob(false)
  if (!job) {
    return null
  }
  const started = spawnSuspendedChildInJob(api, job, spec)
  if (!started) {
    api.terminateJob(job)
    return null
  }
  const { child } = started
  const launched = {
    child,
    withdrawPendingLaunch: () => {
      child.kill()
    }
  }
  if (!started.assigned) {
    // A child exists, never launch it twice. Use the original stop and
    // verification path when it was not admitted to the job.
    api.terminateJob(job)
    return launched
  }
  let notify: (() => void) | undefined
  let verdict: boolean | undefined
  const finish = (): boolean => {
    if (verdict !== undefined) {
      return verdict
    }
    try {
      verdict = api.terminateJob(job)
    } catch {
      verdict = false
    }
    if (verdict) {
      notify?.()
    }
    return verdict
  }
  child.once('error', finish)
  return {
    child,
    withdrawPendingLaunch: finish,
    ownedGroup: {
      onTerminated: (listener) => {
        notify = listener
        if (verdict) {
          listener()
        }
      },
      stop: async () => finish(),
      close: finish
    }
  }
}
