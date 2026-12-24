import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { hasNativeFileDragTypes } from '../../../../../../shared/file-import/native-file-drop'
import {
  createOsFileDropSequence,
  useOsFileDropOwner
} from '@/lib/files/drop/use-os-file-drop-owner'
import { getNativeFileDropRejectionMessage } from '@/lib/files/drop/native-file-drop-rejection-message'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useAppStore } from '@/store/index'
import {
  getFocusedDropRuntimeId,
  getSidebarFloorDropAffordance,
  isSidebarFloorDropRefusedByFocus,
  resolveSidebarFloorDropPath,
  routeSidebarFloorDrop,
  type SidebarFloorDropRoute
} from './sidebar-project-drop'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { userNamedFileAccess } from '@/lib/files/access/local-file-access'
import { listWslHostWindowsPathAccess } from '@/lib/files/os-open/windows-path-access'
import { addOnThisComputerLabel } from '@/lib/workspace/creation/wsl-host-windows-drive-refusal-toast'
import type { AppState } from '@/store/types'
import { resolveWslMappedDrivePath } from '../host-selection/wsl-mapped-drive-path'
import { runWithFinally } from '@/lib/run-with-finally'
import { isWslHostsSettingOn } from '../../../../../../shared/remote-runtime/wsl-hosts/wsl-hosts-setting'

function getWslDropHosts(state: Pick<AppState, 'runtimeEnvironments' | 'settings'>) {
  return listWslHostWindowsPathAccess(
    state.runtimeEnvironments,
    isWslHostsSettingOn(state.settings)
  )
}

/** Routes a drop; a drive mapped to a host's distro share goes to that host, any other as before. */
export async function routeDroppedPath(path: string): Promise<SidebarFloorDropRoute> {
  const sharePath =
    getWslDropHosts(useAppStore.getState()).length > 0
      ? await resolveWslMappedDrivePath(path)
      : null
  // Why: re-read live state; a runtime can be focused while the drop is prepared.
  const state = useAppStore.getState()
  const routeArgs = {
    focusedRuntimeId: getFocusedDropRuntimeId(state.settings),
    wslHosts: getWslDropHosts(state)
  }
  const shareRoute = sharePath ? routeSidebarFloorDrop({ ...routeArgs, path: sharePath }) : null
  return shareRoute?.kind === 'wsl-host'
    ? shareRoute
    : routeSidebarFloorDrop({ ...routeArgs, path })
}

function refuseSidebarFloorDrop(route: SidebarFloorDropRoute): boolean {
  if (route.kind === 'windows-drive-on-wsl-host') {
    toast.error(
      translate(
        'auto.components.sidebar.useSidebarProjectDrop.windowsDriveOnWslHost',
        'Folders on a Windows drive stay on this computer, not in {{value0}}.',
        { value0: route.distro }
      ),
      {
        action: {
          label: addOnThisComputerLabel(),
          // No modal is open during a sidebar drop, so this toast can take the click.
          onClick: () =>
            useAppStore.getState().openModal('add-repo', { addOnThisComputerPath: route.path })
        },
        description: translate(
          'auto.components.sidebar.useSidebarProjectDrop.windowsDriveOnWslHostDescription',
          'Git in WSL is slow on Windows drives. Switch the host to this computer to add it, or drop a folder from \\\\wsl.localhost\\{{value0}}.',
          { value0: route.distro }
        )
      }
    )
    return true
  }
  if (route.kind === 'runtime-focused') {
    toast.error(
      translate(
        'auto.components.sidebar.useSidebarProjectDrop.849ef13dc0',
        'Local folder drops are unavailable for server runtimes.'
      ),
      {
        description: translate(
          'auto.components.sidebar.useSidebarProjectDrop.5ccb56c7be',
          'Use Add Floor to enter a host path.'
        )
      }
    )
    return true
  }
  return false
}

type SidebarFloorDropHandlers = {
  onDragEnter: (event: React.DragEvent<HTMLElement>) => void
  onDragLeave: (event: React.DragEvent<HTMLElement>) => void
}

/** The sidebar owns OS folder drops and offers to add the dropped folder as a project. */
export function useSidebarFloorDrop(): {
  dropOwnerRef: (root: HTMLElement | null) => void
  dropHandlers: SidebarFloorDropHandlers
  affordance: ReturnType<typeof getSidebarFloorDropAffordance>
} {
  const t = useTranslate()
  const openModal = useAppStore((s) => s.openModal)
  const settings = useAppStore((s) => s.settings)
  const runtimeEnvironments = useAppStore((s) => s.runtimeEnvironments)
  const [isDragOver, setIsDragOver] = useState(false)
  const [isHandlingDrop, setIsHandlingDrop] = useState(false)
  const handlingDropRef = useRef(false)
  const dragDepthRef = useRef(0)
  const wslDropHosts = useMemo(
    () => getWslDropHosts({ runtimeEnvironments, settings }),
    [runtimeEnvironments, settings]
  )
  const focusedRuntimeId = getFocusedDropRuntimeId(settings)
  const remoteRuntimeActive = isSidebarFloorDropRefusedByFocus(focusedRuntimeId, wslDropHosts)
  const mountedRef = useMountedRef()

  const clearDragState = useCallback(() => {
    dragDepthRef.current = 0
    setIsDragOver(false)
  }, [])

  useEffect(() => {
    document.addEventListener('drop', clearDragState, true)
    document.addEventListener('dragend', clearDragState, true)
    return () => {
      document.removeEventListener('drop', clearDragState, true)
      document.removeEventListener('dragend', clearDragState, true)
    }
  }, [clearDragState])

  const handleFloorDropPaths = useCallback(
    async (paths: readonly string[]) => {
      const pathResolution = resolveSidebarFloorDropPath(paths)
      if (pathResolution.status === 'empty') {
        return
      }
      if (pathResolution.status === 'multiple') {
        toast.warning(
          translate(
            'auto.components.sidebar.useSidebarProjectDrop.c0315153d1',
            'Drop one folder at a time.'
          )
        )
        return
      }
      // One drop at a time: the share lookup below can take a moment.
      if (handlingDropRef.current) {
        return
      }
      handlingDropRef.current = true
      setIsHandlingDrop(true)
      await runWithFinally(
        async () => {
          try {
            const route = await routeDroppedPath(pathResolution.path)
            if (!mountedRef.current || refuseSidebarFloorDrop(route)) {
              return
            }
            const stat = await window.api.fs.stat({
              filePath: pathResolution.path,
              access: userNamedFileAccess()
            })
            if (!mountedRef.current) {
              return
            }
            if (!stat.isDirectory) {
              toast.error(
                translate(
                  'auto.components.sidebar.useSidebarProjectDrop.451a4638db',
                  'Drop a folder to add it as a floor.'
                )
              )
              return
            }
            openModal(
              'add-repo',
              route.kind === 'wsl-host'
                ? { droppedHostPath: { hostId: route.hostId, path: route.linuxPath } }
                : { droppedLocalPath: route.kind === 'local' ? route.path : pathResolution.path }
            )
          } catch (error) {
            if (mountedRef.current) {
              toast.error(
                translate(
                  'auto.components.sidebar.useSidebarProjectDrop.f34a286c0d',
                  'Could not add dropped folder.'
                ),
                {
                  description: error instanceof Error ? error.message : String(error)
                }
              )
            }
          }
        },
        () => {
          handlingDropRef.current = false
          if (mountedRef.current) {
            setIsHandlingDrop(false)
          }
        }
      )
    },
    [mountedRef, openModal]
  )

  const ownerRef = useRef<HTMLElement | null>(null)
  const [sequence] = useState(createOsFileDropSequence)
  const dropOwnerRef = useOsFileDropOwner(ownerRef, {
    consumer: 'main-reader',
    sequence,
    // A remote runtime cannot add a local folder, so the drag shows "not allowed".
    canAccept: !remoteRuntimeActive,
    onDrop: async (prepared) => {
      for (const failure of prepared.failures) {
        const message = getNativeFileDropRejectionMessage(failure)
        toast.error(message.title, { description: message.description })
      }
      await handleFloorDropPaths(prepared.paths)
    }
  })

  const dropHandlers = useMemo<SidebarFloorDropHandlers>(
    () => ({
      onDragEnter: (event) => {
        if (!hasNativeFileDragTypes(event.dataTransfer.types)) {
          return
        }
        dragDepthRef.current += 1
        setIsDragOver(true)
      },
      onDragLeave: (event) => {
        if (!hasNativeFileDragTypes(event.dataTransfer.types)) {
          return
        }
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
        if (dragDepthRef.current === 0) {
          setIsDragOver(false)
        }
      }
    }),
    []
  )

  return {
    dropOwnerRef,
    dropHandlers,
    affordance: getSidebarFloorDropAffordance(
      {
        isDragOver,
        isHandlingDrop,
        remoteRuntimeActive,
        wslDropsOnly: focusedRuntimeId !== null && !remoteRuntimeActive
      },
      t
    )
  }
}
