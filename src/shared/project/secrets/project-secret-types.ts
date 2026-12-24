import type { ExecutionHostId } from '../../execution-host/execution-host'

export type FloorSecretProviderKind =
  | 'host-vault'
  | 'aws-secrets-manager'
  | 'onepassword'
  | 'host-env'

export type HostSecretBindingValue =
  | {
      kind: 'host-vault'
      /** Opaque host-local key inside Electron safeStorage or orcad's host vault. Never crosses hosts. */
      sealedRef: string
    }
  | {
      kind: 'aws-secrets-manager'
      /** Secret name or full ARN in AWS Secrets Manager. */
      secretId: string
      /** Optional JSON property key when SecretString stores a JSON object. */
      jsonKey?: string
      region?: string
      profile?: string
    }
  | {
      kind: 'onepassword'
      /** Secret reference in `op://<vault>/<item>/<field>` format. */
      reference: string
      account?: string
    }
  | {
      kind: 'host-env'
      envVarName: string
    }

/** Host-local binding mapping a Project's declared secret name to a host-resolvable source.
 * Stored strictly per execution host — never embedded on portable Project rows. */
export type HostFloorSecretBinding = {
  projectId: string
  hostId: ExecutionHostId
  name: string
  value: HostSecretBindingValue
  updatedAt: number
}

/** Wire-safe summary returned to UI/clients — never carries raw secret values or sealed blobs. */
export type FloorSecretBindingSummary = {
  name: string
  kind: FloorSecretProviderKind
  /** Non-secret external reference display (e.g. `op://...` or AWS secretId/jsonKey). */
  referenceDisplay?: string
  updatedAt: number
}

export type FloorSecretResolutionStatus =
  | 'resolved'
  | 'missing-binding'
  | 'resolution-failed'
  | 'ref-rejected'

export type FloorSecretCheckEntry = {
  name: string
  required: boolean
  status: FloorSecretResolutionStatus
  providerKind?: FloorSecretProviderKind
  error?: string
}

export type FloorSecretReadinessResult = {
  ready: boolean
  entries: FloorSecretCheckEntry[]
  /** Resolved plaintext env map — stays strictly in-memory on the executing host for process injection. */
  resolvedEnv: Record<string, string>
}

export function summarizeSecretBinding(binding: HostFloorSecretBinding): FloorSecretBindingSummary {
  const { value } = binding
  switch (value.kind) {
    case 'host-vault':
      return {
        name: binding.name,
        kind: value.kind,
        updatedAt: binding.updatedAt
      }
    case 'aws-secrets-manager':
      return {
        name: binding.name,
        kind: value.kind,
        referenceDisplay: value.jsonKey ? `${value.secretId}#${value.jsonKey}` : value.secretId,
        updatedAt: binding.updatedAt
      }
    case 'onepassword':
      return {
        name: binding.name,
        kind: value.kind,
        referenceDisplay: value.reference,
        updatedAt: binding.updatedAt
      }
    case 'host-env':
      return {
        name: binding.name,
        kind: value.kind,
        referenceDisplay: `$${value.envVarName}`,
        updatedAt: binding.updatedAt
      }
  }
}
