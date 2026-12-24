import type { PersistedState } from '../../../../shared/orca-profiles/persisted-state-types'
import type { StoreRuntimeState } from '../store-runtime-state'

export type LoadedProfileState = PersistedState & {
  settings: PersistedState['settings'] & { experimentalNativeChat?: unknown }
}

export type LoadedStateParsingOperationsRuntime = Pick<
  StoreRuntimeState,
  | 'automationRunsChanges'
  | 'dataFile'
  | 'githubCacheDirty'
  | 'githubCacheLegacyFileHash'
  | 'githubCachePersistenceDisabled'
  | 'loadNeedsSave'
  | 'originalExperimentalNativeChat'
  | 'protectedSecrets'
  | 'storageAuthority'
  | 'terminalScrollbackSnapshotStorage'
>
