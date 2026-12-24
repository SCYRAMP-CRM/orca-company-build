export type FloorCloudMachineSize = 'standard' | 'large'

export type FloorCloudSecretProviderMode = 'cloud-vault' | 'external-vault' | 'hybrid'

export type FloorCloudExternalVaultConfig =
  | {
      provider: 'aws-secrets-manager'
      /** IAM role ARN assumed via OIDC in Orca Cloud (no static AWS keys stored). */
      roleArn: string
      region: string
    }
  | {
      provider: 'onepassword'
      /** Optional 1Password Connect server URL; omitted uses a 1Password Service Account. */
      connectHost?: string
    }

/** Cloud execution target metadata attached to a unified Project.
 * Replaces standalone Cloud `environments` and `CloudApiProject` wrappers. */
export type FloorCloudTarget = {
  machineSize: FloorCloudMachineSize
  region?: string
  activeBuildId?: string
  githubInstallationId?: string
  secretProviderMode: FloorCloudSecretProviderMode
  externalVault?: FloorCloudExternalVaultConfig
  /** Optional cloud-specific build script override when not authored in orca.yaml `scripts.initialize`. */
  installScriptOverride?: string
}
