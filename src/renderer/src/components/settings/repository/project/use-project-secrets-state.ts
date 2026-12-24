import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type {
  Floor,
  ProjectConfig,
  ProjectSecretDeclaration
} from '../../../../../../shared/project/project-types'
import type {
  FloorSecretBindingSummary,
  FloorSecretCheckEntry
} from '../../../../../../shared/project/secrets/project-secret-types'
import type { OrcaHooks } from '../../../../../../shared/workspace-setup/orca-yaml-hook-types'
import { useAppStore } from '@/store/index'
import {
  checkFloorSecretsReadiness,
  deleteFloorSecretBinding,
  listFloorSecretBindings,
  setFloorSecretBinding,
  syncFloorConfigToRemoteHost
} from '@/lib/project-secrets/project-secret-host-client'
import { useTranslate } from '@/i18n/use-translate'
import type { SecretBindingSaveInput } from './ProjectSecretBindingDialog'

export type SecretBindingTarget = {
  id: ExecutionHostId
  label: string
  isRemote: boolean
}

export function useFloorSecretsState(floor: Floor | null, yamlHooks: OrcaHooks | null) {
  const t = useTranslate()
  const floorHostSetups = useAppStore((s) => s.projectHostSetups)
  const runtimeEnvironments = useAppStore((s) => s.runtimeEnvironments)
  const [selectedHostIdOverride, setSelectedHostIdOverride] = useState<ExecutionHostId | null>(null)
  const [bindings, setBindings] = useState<FloorSecretBindingSummary[]>([])
  const [readinessByName, setReadinessByName] = useState<Record<string, FloorSecretCheckEntry>>({})
  const [checkingReadiness, setCheckingReadiness] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)

  const bindingTargets = useMemo<SecretBindingTarget[]>(() => {
    if (!floor) {
      return []
    }
    const seen = new Set<ExecutionHostId>()
    const targets: SecretBindingTarget[] = []
    for (const setup of floorHostSetups) {
      if (setup.projectId !== floor.id || seen.has(setup.hostId)) {
        continue
      }
      const parsed = parseExecutionHostId(setup.hostId)
      if (parsed?.kind === 'ssh') {
        continue
      }
      seen.add(setup.hostId)
      const isRemote = parsed?.kind === 'runtime'
      const env = isRemote
        ? runtimeEnvironments.find((entry) => entry.id === parsed.environmentId)
        : null
      targets.push({
        id: setup.hostId,
        label: isRemote
          ? (env?.name ?? parsed.environmentId)
          : t('settings.project.secrets.localHost', 'This device'),
        isRemote
      })
    }
    if (targets.length === 0) {
      targets.push({
        id: LOCAL_EXECUTION_HOST_ID,
        label: t('settings.project.secrets.localHost', 'This device'),
        isRemote: false
      })
    }
    return targets
  }, [floor, floorHostSetups, runtimeEnvironments, t])

  const activeTarget =
    bindingTargets.find((entry) => entry.id === selectedHostIdOverride) ?? bindingTargets[0]
  const activeHostId = activeTarget?.id ?? LOCAL_EXECUTION_HOST_ID
  const activeHostLabel =
    activeTarget?.label ?? t('settings.project.secrets.localHost', 'This device')

  const yamlSecretNames = useMemo(
    () => new Set((yamlHooks?.secrets ?? []).map((decl) => decl.name)),
    [yamlHooks?.secrets]
  )

  const declarations = useMemo<ProjectSecretDeclaration[]>(() => {
    const map = new Map<string, ProjectSecretDeclaration>()
    for (const decl of yamlHooks?.secrets ?? []) {
      map.set(decl.name, decl)
    }
    for (const decl of floor?.config?.secretDeclarations ?? []) {
      map.set(decl.name, decl)
    }
    return [...map.values()]
  }, [floor?.config?.secretDeclarations, yamlHooks?.secrets])

  const bindingsSeqRef = useRef(0)
  const readinessSeqRef = useRef(0)

  const loadBindings = useCallback(async (): Promise<void> => {
    if (!floor) {
      return
    }
    const seq = ++bindingsSeqRef.current
    try {
      const list = await listFloorSecretBindings(floor.id, activeHostId)
      if (bindingsSeqRef.current !== seq) {
        return
      }
      setBindings(list)
      setCheckError(null)
    } catch (error) {
      if (bindingsSeqRef.current !== seq) {
        return
      }
      setBindings([])
      setCheckError(error instanceof Error ? error.message : String(error))
    }
  }, [floor, activeHostId])

  useEffect(() => {
    void loadBindings()
  }, [loadBindings])

  // Clear cached readiness badges whenever secret connector enablement/config changes.
  const connectorsKey = JSON.stringify(floor?.config?.secretConnectors ?? null)
  useEffect(() => {
    readinessSeqRef.current += 1
    setReadinessByName({})
    setCheckingReadiness(false)
  }, [connectorsKey])

  const switchHost = (nextId: string): void => {
    const matched = bindingTargets.find((entry) => entry.id === nextId)
    if (!matched) {
      return
    }
    readinessSeqRef.current += 1
    setSelectedHostIdOverride(matched.id)
    setBindings([])
    setReadinessByName({})
    setCheckingReadiness(false)
    setCheckError(null)
  }

  const clearReadinessFor = (name: string): void => {
    setReadinessByName((prev) => {
      const next = { ...prev }
      delete next[name]
      return next
    })
  }

  const clearValueOnActiveHost = async (name: string): Promise<void> => {
    if (!floor) {
      return
    }
    try {
      await deleteFloorSecretBinding(floor.id, name, activeHostId)
      clearReadinessFor(name)
      await loadBindings()
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : String(error))
    }
  }

  const clearValueOnAllHosts = async (name: string): Promise<string[]> => {
    if (!floor) {
      return []
    }
    const results = await Promise.allSettled(
      bindingTargets.map((target) => deleteFloorSecretBinding(floor.id, name, target.id))
    )
    const failedHosts: string[] = []
    for (let i = 0; i < results.length; i++) {
      if (results[i]?.status === 'rejected') {
        failedHosts.push(bindingTargets[i]?.label ?? bindingTargets[i]?.id ?? 'unknown')
      }
    }
    clearReadinessFor(name)
    await loadBindings()
    return failedHosts
  }

  const saveBinding = async (
    input: SecretBindingSaveInput,
    configOverride?: ProjectConfig
  ): Promise<void> => {
    const latestConfig =
      configOverride ??
      (floor
        ? useAppStore.getState().projects.find((entry) => entry.id === floor.id)?.config
        : undefined) ??
      floor?.config
    // Push the latest config only to the target host so external-provider binding sees connectors without clobbering sibling hosts.
    if (
      floor &&
      latestConfig &&
      activeTarget?.isRemote &&
      (input.kind === 'aws-secrets-manager' || input.kind === 'onepassword')
    ) {
      await syncFloorConfigToRemoteHost(floor.id, latestConfig, activeHostId)
    }
    await setFloorSecretBinding(input, activeHostId)
    clearReadinessFor(input.name)
    await loadBindings()
  }

  const checkReadiness = (): void => {
    if (!floor) {
      return
    }
    const seq = ++readinessSeqRef.current
    setCheckingReadiness(true)
    setCheckError(null)
    void checkFloorSecretsReadiness(
      { projectId: floor.id, declarations, fresh: true },
      activeHostId
    ).then(
      (result) => {
        if (readinessSeqRef.current !== seq) {
          return
        }
        const next: Record<string, FloorSecretCheckEntry> = {}
        for (const entry of result.entries) {
          next[entry.name] = entry
        }
        setReadinessByName(next)
        setCheckingReadiness(false)
      },
      (error) => {
        if (readinessSeqRef.current !== seq) {
          return
        }
        setCheckError(error instanceof Error ? error.message : String(error))
        setCheckingReadiness(false)
      }
    )
  }

  return {
    bindingTargets,
    activeTarget,
    activeHostId,
    activeHostLabel,
    yamlSecretNames,
    declarations,
    bindings,
    readinessByName,
    checkingReadiness,
    checkError,
    switchHost,
    clearValueOnActiveHost,
    clearValueOnAllHosts,
    saveBinding,
    checkReadiness
  }
}
