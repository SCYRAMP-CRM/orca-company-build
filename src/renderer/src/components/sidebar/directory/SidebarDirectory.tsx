import React from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { FloorMeasurementsContext } from './floor-measurements'
import type { SidebarDirectory } from './use-sidebar-directory'
import './sidebar-directory.css'

export function SidebarDirectoryControls({
  directory,
  children
}: {
  directory?: SidebarDirectory
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  if (!directory) {
    return <>{children}</>
  }

  const { tab, query, edit } = directory
  const placeholder =
    tab === 'agents'
      ? t('sidebar.directory.searchAgents', 'Search agents')
      : t('sidebar.directory.searchFloors', 'Search floors')
  const clearLabel =
    tab === 'agents'
      ? t('sidebar.directory.clearAgents', 'Clear agent search')
      : t('sidebar.directory.clearFloors', 'Clear floor search')
  return (
    <div data-directory-controls="tabs" className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <Input
            key={tab}
            role="searchbox"
            variant="sidebarSearch"
            className="h-8"
            adornment={query ? 'clearButton' : 'none'}
            aria-label={placeholder}
            placeholder={placeholder}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="search"
            value={query}
            onChange={(event) => edit(event.currentTarget.value, event.currentTarget)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) {
                return
              }
              if (event.key === 'Escape' && query) {
                event.preventDefault()
                event.stopPropagation()
                edit('', event.currentTarget)
              }
            }}
          />
          {query ? (
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-sm"
              aria-label={clearLabel}
              data-directory-clear={tab}
              className="absolute end-0 top-0"
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => edit('', event.currentTarget)}
            >
              <X aria-hidden />
            </Button>
          ) : null}
        </div>
        <div data-directory-palette="">
          <Tooltip>
            <TooltipTrigger asChild>{children}</TooltipTrigger>
            <TooltipContent>
              {t('bots.palette.sidebarSearchLabel', 'Search agents, workspaces, and browser tabs')}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      <TabsList
        size="sm"
        className="w-full"
        aria-label={t('sidebar.directory.lists', 'Sidebar lists')}
      >
        <TabsTrigger value="agents">{t('sidebar.directory.agents', 'Agents')}</TabsTrigger>
        <TabsTrigger value="floors">{t('sidebar.directory.floors', 'Floors')}</TabsTrigger>
      </TabsList>
    </div>
  )
}

export function SidebarDirectoryTabs({
  directory,
  navigation,
  agents,
  floors
}: {
  directory: SidebarDirectory
  navigation: React.ReactNode
  agents: React.ReactNode
  floors: React.ReactNode
}): React.JSX.Element {
  return (
    <Tabs value={directory.tab} onValueChange={directory.select} className="min-h-0 flex-1">
      <div className="flex min-h-0 flex-1 flex-col">
        {navigation}
        {/* One grid cell keeps both virtualizers measured at the same height. A hidden
          list stays mounted for scroll and row state, with no focus or touch targets. */}
        <div data-directory-panels="" className="grid min-h-24 flex-1 grid-cols-1 grid-rows-1">
          {(['agents', 'floors'] as const).map((name) => {
            const inactive = name !== directory.tab
            return (
              <TabsContent
                key={name}
                forceMount
                value={name}
                data-directory-panel={name}
                aria-hidden={inactive || undefined}
                inert={inactive || undefined}
                className="col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col data-[state=inactive]:invisible data-[state=inactive]:pointer-events-none"
              >
                <div
                  className={cn(
                    'scrollbar-sleek flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain',
                    inactive && 'opacity-0'
                  )}
                >
                  {name === 'agents' ? (
                    agents
                  ) : (
                    <FloorMeasurementsContext.Provider value={directory.floorMeasurements}>
                      {floors}
                    </FloorMeasurementsContext.Provider>
                  )}
                </div>
              </TabsContent>
            )
          })}
        </div>
      </div>
    </Tabs>
  )
}
