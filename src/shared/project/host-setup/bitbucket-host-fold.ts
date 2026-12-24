import { normalizeBitbucketRemoteHost } from '../../git/remotes/git-remote-host-alias'
import { GIT_REMOTE_PROJECT_ID_PREFIX } from './project-host-setup-projection'

/** A remote key saved while ssh.bitbucket.org kept its own host, in today's bitbucket.org form. */
export function foldBitbucketSshRemoteKey(key: string): string {
  const slash = key.indexOf('/')
  if (slash <= 0) {
    return key
  }
  const host = normalizeBitbucketRemoteHost(key.slice(0, slash))
  return host === 'bitbucket.org' ? `${host}${key.slice(slash)}` : key
}

export function foldBitbucketSshFloorId(floorId: string): string {
  if (!floorId.startsWith(GIT_REMOTE_PROJECT_ID_PREFIX)) {
    return floorId
  }
  const key = floorId.slice(GIT_REMOTE_PROJECT_ID_PREFIX.length)
  return `${GIT_REMOTE_PROJECT_ID_PREFIX}${foldBitbucketSshRemoteKey(key)}`
}
