import React from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store/index'
import { cn } from '@/lib/class-names'
import { getScreenSubmitModifierLabel } from '@/lib/keyboard/screen-submit-shortcut'
import { resolveFloorCloneUrlPrefill } from '@/lib/workspace/creation/project-clone-url-prefill'
import { useContextualTour } from '@/components/contextual-tours/use-contextual-tour'
import {
  AddRemoteHostDialog,
  type AddRemoteHostMode
} from '@/components/sidebar/host-admission/ssh/AddRemoteHostDialog'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import type * as SetProjectLocationDialogModule from '@/components/new-workspace/project-location/SetProjectLocationDialog'
import { unwrapRuntimeRpcResult } from '@/runtime/rpc/calls/runtime-rpc-result'
import { withUiConnectTimeout } from '@/ssh/ssh-connect-ui-timeout'
import { isSshConnectInFlight, trackSshConnect } from '@/ssh/ssh-connect-in-flight'
import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeStatus } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { AddRepoDialogEntryRequest } from '@/components/sidebar/project-admission/dialog/add-repo-dialog-types'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { SparsePresetDraftState } from '@/components/sparse/SparseCheckoutPresetSelect'
import { NewWorkspaceComposerAdvancedSection } from './NewWorkspaceComposerAdvancedSection'
import { NewWorkspaceComposerAgentSection } from './NewWorkspaceComposerAgentSection'
import { NewWorkspaceComposerFooter } from './NewWorkspaceComposerFooter'
import { NewWorkspaceComposerNameSection } from './NewWorkspaceComposerNameSection'
import { ComposerMemberBaseBranchesSection } from '../branch-selection/ComposerMemberBaseBranchesSection'
import { NewWorkspaceComposerFloorSection } from './NewWorkspaceComposerProjectSection'
import {
  EMPTY_EPHEMERAL_VM_RECIPES,
  EMPTY_PROJECT_HOST_SETUP_OPTIONS,
  EMPTY_PROJECT_OPTIONS,
  type NewWorkspaceComposerCardProps
} from './new-workspace-composer-card-props'
import type { NeedsSetupFloorHostOption } from '../../../lib/workspace/creation/project-host-setup-options'
import { toastHostConnectFailure } from './new-workspace-composer-host-connect-failure'
import { getSshStatusLabel } from './new-workspace-composer-ssh-status'
import { useNewWorkspaceComposerFileDrop } from './use-new-workspace-composer-file-drop'
import { useComposerFileDragOver } from './use-composer-file-drag-over'
import { buildDefaultAgentSettingsUpdate } from '../../../../../shared/agent-launch/choices/default-agent-settings'

// Lazy-load the project-location browser outside boot; warming shares this module entry with the click.
const loadSetFloorLocationDialog = (): Promise<typeof SetProjectLocationDialogModule> =>
  import('@/components/new-workspace/project-location/SetProjectLocationDialog')

const SetFloorLocationDialog = lazyWithRetry(
  () =>
    loadSetFloorLocationDialog().then((module) => ({
      default: module.SetFloorLocationDialog
    })),
  { reloadKey: 'set-project-location-dialog' }
)

export default function NewWorkspaceComposerCard(
  props: NewWorkspaceComposerCardProps
): React.JSX.Element {
  const t = useTranslate()
  useTranslation()
  const {
    contextualTourSource,
    containerClassName,
    contentClassName,
    composerRef,
    onComposerNodeChange,
    nameInputRef,
    eligibleRepos,
    repoId,
    selectedRepoIsGit,
    onFloorHostSetupChange,
    selectedRepoSshStatus,
    setupConfig,
    setupControlsEnabled = true,
    selectedProjectId = null,
    parentWorktreeId,
    onParentWorktreeIdChange,
    selectedRepoExecutionHostId,
    selectedRepoProjectId,
    activeFolderWorkspaceId,
    onAddProjectOverride,
    onAddProjectEntryRequest,
    onNestedDialogOpenChange
  } = props
  const floorOptions = props.projectOptions ?? EMPTY_PROJECT_OPTIONS
  const floorHostSetupOptions = props.projectHostSetupOptions ?? EMPTY_PROJECT_HOST_SETUP_OPTIONS
  const ephemeralVmRecipes = props.ephemeralVmRecipes ?? EMPTY_EPHEMERAL_VM_RECIPES
  const { isFileDragOver, dragHandlers } = useComposerFileDragOver()
  const attachDropOwner = useNewWorkspaceComposerFileDrop({
    projectPath: props.selectedRepoPath,
    hostId: selectedRepoExecutionHostId,
    connectionId: props.selectedRepoConnectionId,
    applyDrop: props.onNativeFileDrop
  })
  const openModal = useAppStore((state) => state.openModal)
  const activeModal = useAppStore((state) => state.activeModal)
  const defaultTuiAgent = useAppStore((state) => state.settings?.defaultTuiAgent ?? null)
  const updateSettings = useAppStore((state) => state.updateSettings)
  const floors = useAppStore((state) => state.projects)
  const repos = useAppStore((state) => state.repos)
  const nameInputFocusFrameRef = React.useRef<number | null>(null)
  const branchNameInputId = React.useId()
  const floorDescriptionId = React.useId()
  const [sparseDraftState, setSparseDraftState] = React.useState<SparsePresetDraftState>('idle')
  const sparseHasUnsavedChanges = sparseDraftState === 'unsaved'
  const [addRemoteHostMode, setAddRemoteHostMode] = React.useState<AddRemoteHostMode | null>(null)
  const [addWslDistro, setAddWslDistro] = React.useState<string>()
  const remoteHostDialogOpenRef = React.useRef(false)
  const handleRemoteHostModeChange = React.useCallback(
    (nextMode: AddRemoteHostMode | null): void => {
      const nextOpen = nextMode !== null
      if (remoteHostDialogOpenRef.current !== nextOpen) {
        remoteHostDialogOpenRef.current = nextOpen
        onNestedDialogOpenChange?.(nextOpen)
      }
      setAddRemoteHostMode(nextMode)
    },
    [onNestedDialogOpenChange]
  )
  const [setLocationOption, setSetLocationOption] =
    React.useState<NeedsSetupFloorHostOption | null>(null)
  // Retain the dialog while its cleared option drives the close animation.
  const [setLocationDialogMounted, setSetLocationDialogMounted] = React.useState(false)

  const selectedRepo = eligibleRepos.find((candidate) => candidate.id === repoId)
  const selectedRepoName = selectedRepo?.displayName ?? selectedRepo?.path ?? 'This project'
  const selectedFloorName =
    floorOptions.find((candidate) => candidate.id === selectedProjectId)?.displayName ??
    selectedRepoName
  const defaultCloneUrl = resolveFloorCloneUrlPrefill(floors, repos, selectedProjectId)
  const readyFloorHostSetupOptions = floorHostSetupOptions.filter(
    (option) => option.kind === 'ready'
  )
  const needsSetupFloorHostSetupOptions = floorHostSetupOptions.filter(
    (option) => option.kind === 'needs-setup'
  )
  // Warm when a usable Set location row appears so reading the picker overlaps the chunk load.
  const hasSetLocationOption = needsSetupFloorHostSetupOptions.some(
    (option) => option.canSetLocation
  )
  React.useEffect(() => {
    if (hasSetLocationOption) {
      void loadSetFloorLocationDialog().catch(() => {})
    }
  }, [hasSetLocationOption])
  const shouldShowRunTargetPicker =
    readyFloorHostSetupOptions.length > 0 ||
    ephemeralVmRecipes.length > 0 ||
    needsSetupFloorHostSetupOptions.length > 0
  const sshStatusLabel = selectedRepoSshStatus
    ? getSshStatusLabel(selectedRepoSshStatus)
    : t('auto.components.NewWorkspaceComposerCard.notConnected', 'Not connected')
  const connectButtonLabel =
    selectedRepoSshStatus === 'disconnected' || selectedRepoSshStatus === null
      ? t('auto.components.NewWorkspaceComposerCard.connect', 'Connect')
      : t('auto.components.NewWorkspaceComposerCard.reconnect', 'Reconnect')
  const showSetupAgentStartupPolicy =
    setupControlsEnabled && setupConfig !== null && setupConfig.kind !== 'default-tabs'

  const cancelNameInputFocusFrame = React.useCallback((): void => {
    if (nameInputFocusFrameRef.current !== null) {
      cancelAnimationFrame(nameInputFocusFrameRef.current)
      nameInputFocusFrameRef.current = null
    }
  }, [])
  const setComposerNode = React.useCallback(
    (node: HTMLDivElement | null): void => {
      if (!node) {
        cancelNameInputFocusFrame()
      }
      attachDropOwner(node)
      if (composerRef) {
        composerRef.current = node
      }
      onComposerNodeChange?.(node)
    },
    [attachDropOwner, cancelNameInputFocusFrame, composerRef, onComposerNodeChange]
  )
  const focusNameInput = React.useCallback((): void => {
    cancelNameInputFocusFrame()
    nameInputFocusFrameRef.current = requestAnimationFrame(() => {
      nameInputFocusFrameRef.current = null
      nameInputRef?.current?.focus()
    })
  }, [cancelNameInputFocusFrame, nameInputRef])
  const handleAddFloor = React.useCallback((): void => {
    if (onAddProjectOverride) {
      onAddProjectOverride()
      return
    }
    openModal('add-repo')
  }, [onAddProjectOverride, openModal])
  const handleAddFloorEntryRequest = React.useCallback(
    (entryRequest: AddRepoDialogEntryRequest): void => {
      if (onAddProjectEntryRequest) {
        onAddProjectEntryRequest(entryRequest)
        return
      }
      openModal('add-repo', { entryRequest })
    },
    [onAddProjectEntryRequest, openModal]
  )
  const handleSetLocation = React.useCallback(
    (option: NeedsSetupFloorHostOption): void => {
      setSetLocationDialogMounted(true)
      setSetLocationOption(option)
      onNestedDialogOpenChange?.(true)
    },
    [onNestedDialogOpenChange]
  )
  const handleSetLocationClose = React.useCallback((): void => {
    setSetLocationOption(null)
    onNestedDialogOpenChange?.(false)
  }, [onNestedDialogOpenChange])
  const handleSetLocationReady = React.useCallback(
    (setupId: string): void => {
      handleSetLocationClose()
      onFloorHostSetupChange?.(setupId)
    },
    [handleSetLocationClose, onFloorHostSetupChange]
  )
  const handleConnectRunTargetHost = React.useCallback(
    async (option: NeedsSetupFloorHostOption): Promise<void> => {
      const action = option.connectAction
      if (!action) {
        return
      }
      try {
        if (action.kind === 'ssh') {
          if (isSshConnectInFlight(action.targetId)) {
            return
          }
          await withUiConnectTimeout(
            trackSshConnect(action.targetId, window.api.ssh.connect({ targetId: action.targetId }))
          )
          return
        }
        // Why: only an explicit connect lifts the sign-in gate, so a password host can prompt.
        const response = await window.api.runtimeEnvironments.connect({
          selector: action.environmentId,
          timeoutMs: 15_000
        })
        unwrapRuntimeRpcResult<RuntimeStatus>(response)
        await useAppStore.getState().readRuntimeHostStatusSnapshots()
      } catch (error) {
        if (action.kind === 'runtime') {
          await useAppStore.getState().readRuntimeHostStatusSnapshots()
        }
        toastHostConnectFailure(action, error)
      }
    },
    []
  )
  const handleSetDefaultAgent = React.useCallback(
    (next: TuiAgent | 'blank' | null): void => {
      void updateSettings(buildDefaultAgentSettingsUpdate(next))
    },
    [updateSettings]
  )
  const handleNamePlainEnter = React.useCallback((): void => {
    const agentTrigger = composerRef?.current?.querySelector<HTMLElement>(
      '[data-agent-launch-picker-trigger="true"]'
    )
    agentTrigger?.focus()
  }, [composerRef])

  useContextualTour(
    'workspace-creation',
    floorOptions.length > 0 && Boolean(selectedProjectId),
    contextualTourSource ??
      (activeModal === 'new-workspace-composer'
        ? 'workspace_creation_modal'
        : 'workspace_creation_visible')
  )

  return (
    <div
      ref={setComposerNode}
      data-workspace-composer-root="true"
      data-sparse-preset-editing={sparseHasUnsavedChanges ? 'true' : undefined}
      onDragEnter={dragHandlers.onDragEnter}
      onDragLeave={dragHandlers.onDragLeave}
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col gap-1 rounded-md transition',
        isFileDragOver &&
          props.selectedRepoPath &&
          selectedRepoExecutionHostId &&
          props.onNativeFileDrop &&
          'ring-2 ring-ring/30',
        containerClassName
      )}
    >
      <div className={cn('min-h-0 min-w-0 space-y-4 pt-3', contentClassName)}>
        <NewWorkspaceComposerFloorSection
          {...props}
          disabled={sparseHasUnsavedChanges}
          projectOptions={floorOptions}
          projectHostSetupOptions={floorHostSetupOptions}
          ephemeralVmRecipes={ephemeralVmRecipes}
          projectDescriptionId={floorDescriptionId}
          onAddProject={handleAddFloor}
          onAddProjectEntryRequest={handleAddFloorEntryRequest}
          handleOpenRemoteHostDialog={handleRemoteHostModeChange}
          focusNameInput={focusNameInput}
          shouldShowRunTargetPicker={shouldShowRunTargetPicker}
          handleProjectHostSetupChange={(setupId) => onFloorHostSetupChange?.(setupId)}
          handleAddSshHost={() => handleRemoteHostModeChange('ssh')}
          handleAddRemoteServer={() => handleRemoteHostModeChange('server')}
          handleAddWslDistro={(distro) => {
            setAddWslDistro(distro)
            handleRemoteHostModeChange('wsl')
          }}
          handleConnectRunTargetHost={handleConnectRunTargetHost}
          handleSetLocation={handleSetLocation}
          sshStatusLabel={sshStatusLabel}
          connectButtonLabel={connectButtonLabel}
          selectedProjectName={selectedFloorName}
        />
        <NewWorkspaceComposerNameSection {...props} onNamePlainEnter={handleNamePlainEnter} />
        <ComposerMemberBaseBranchesSection
          key={selectedProjectId ?? selectedRepoProjectId ?? repoId}
          projectId={selectedProjectId ?? selectedRepoProjectId}
          repoId={repoId}
          executionHostId={selectedRepoExecutionHostId}
        />
        <NewWorkspaceComposerAgentSection
          {...props}
          createDisabled={props.createDisabled || sparseHasUnsavedChanges}
          setupFailed={Boolean(
            import.meta.env.DEV && setupControlsEnabled && setupConfig && props.setupFailure
          )}
          defaultTuiAgent={defaultTuiAgent}
          handleSetDefaultAgent={handleSetDefaultAgent}
        />
        <NewWorkspaceComposerAdvancedSection
          {...props}
          onSparseDraftStateChange={setSparseDraftState}
          sparseDraftState={sparseDraftState}
          branchNameInputId={branchNameInputId}
          showSetupAgentStartupPolicy={showSetupAgentStartupPolicy}
          parentWorktreeId={parentWorktreeId}
          onParentWorktreeIdChange={onParentWorktreeIdChange}
          selectedRepoExecutionHostId={selectedRepoExecutionHostId}
          selectedRepoProjectId={selectedRepoProjectId}
          activeFolderWorkspaceId={activeFolderWorkspaceId}
        />
      </div>
      <div className="shrink-0 space-y-1 pt-2.5">
        <NewWorkspaceComposerFooter
          {...props}
          createDisabled={props.createDisabled || sparseHasUnsavedChanges}
          createDisabledReason={
            sparseHasUnsavedChanges
              ? t(
                  'auto.components.NewWorkspaceComposerCard.unsavedPresetCreateHint',
                  'Unsaved preset changes. Save or cancel in Advanced to create.'
                )
              : undefined
          }
          submitShortcutModifierLabel={getScreenSubmitModifierLabel()}
        />
      </div>
      <AddRemoteHostDialog
        mode={addRemoteHostMode}
        onOpenChange={handleRemoteHostModeChange}
        wslDistro={addWslDistro}
      />
      {setLocationDialogMounted ? (
        <React.Suspense fallback={null}>
          <SetFloorLocationDialog
            option={setLocationOption}
            projectName={selectedFloorName}
            projectKind={selectedRepoIsGit ? 'git' : 'folder'}
            defaultCloneUrl={defaultCloneUrl}
            onClose={handleSetLocationClose}
            onReady={handleSetLocationReady}
          />
        </React.Suspense>
      ) : null}
    </div>
  )
}
