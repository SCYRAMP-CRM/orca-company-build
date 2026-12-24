// The open item's two tabs, Issue and Steps, beside its Back row, with Steps' own controls. Steps
// keeps the question, its choices and the reply box, and can take the whole window.
import { createPortal } from 'react-dom'
import { Maximize2, Minimize2 } from 'lucide-react'
import {
  isPairedWebClientWindow,
  shouldRenderDesktopWindowChrome
} from '@/app-shell/chrome/desktop-window-chrome'
import { getRendererAppPlatform } from '@/app-shell/platform/renderer-app-platform'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'

export type BotItemFace = 'issue' | 'steps'

export function BotItemFaceControls({
  face,
  onFace,
  diagram,
  onDiagram,
  maximized,
  onMaximized
}: {
  face: BotItemFace
  onFace: (face: BotItemFace) => void
  diagram: boolean
  onDiagram: (diagram: boolean) => void
  maximized: boolean
  onMaximized: (maximized: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1">
      {face === 'steps' ? (
        <Button
          variant="outline"
          size="xs"
          aria-pressed={diagram}
          onClick={() => onDiagram(!diagram)}
        >
          {diagram
            ? t('bots.issues.hideDiagram', 'Hide diagram')
            : t('bots.issues.diagram', 'Diagram')}
        </Button>
      ) : null}
      {face === 'steps' || maximized ? (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={
            maximized ? t('bots.issues.restore', 'Restore') : t('bots.issues.maximize', 'Maximize')
          }
          onClick={() => onMaximized(!maximized)}
        >
          {maximized ? <Minimize2 /> : <Maximize2 />}
        </Button>
      ) : null}
      <ToggleGroup
        type="single"
        variant="segmented-card"
        size="sm"
        value={face}
        onValueChange={(next) => (next === 'issue' || next === 'steps') && onFace(next)}
      >
        <ToggleGroupItem value="issue">{t('bots.issues.issue', 'Goal')}</ToggleGroupItem>
        <ToggleGroupItem value="steps">{t('bots.issues.steps.title', 'Steps')}</ToggleGroupItem>
      </ToggleGroup>
    </span>
  )
}

/** The page's arrows: Up and Down walk the issues, and on Steps, Left and Right walk the steps. True when
 *  it took one. Never while typing, and never one a control under it already used. */
export function takeBotItemStepsKey(
  event: React.KeyboardEvent<HTMLElement>,
  stepIssue: ((direction: 1 | -1) => void) | null
): boolean {
  const { key, target, currentTarget } = event
  if (
    event.defaultPrevented ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    !(target instanceof Element) ||
    !currentTarget.contains(target) ||
    isEditableTarget(target)
  ) {
    return false
  }
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    // The steps card's own buttons, so a key and a click do the same; they stop at the ends.
    const move = key === 'ArrowLeft' ? 'previous' : 'next'
    const button = currentTarget.querySelector<HTMLElement>(`[data-issue-step-move="${move}"]`)
    if (!button) {
      return false
    }
    button.click()
  } else if ((key === 'ArrowUp' || key === 'ArrowDown') && stepIssue) {
    stepIssue(key === 'ArrowDown' ? 1 : -1)
  } else {
    return false
  }
  event.preventDefault()
  return true
}

/** Draws the item over the whole window while `maximized`. */
export function BotItemMaximized({
  maximized,
  children
}: {
  maximized: boolean
  children: React.ReactNode
}): React.ReactNode {
  if (!maximized) {
    return children
  }
  // The Windows and Linux window buttons sit over the window's top right corner.
  const underWindowButtons = shouldRenderDesktopWindowChrome({
    platform: getRendererAppPlatform(),
    isWebClient: isPairedWebClientWindow()
  })
  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-40 flex flex-col bg-sidebar text-foreground [-webkit-app-region:no-drag]',
        underWindowButtons && 'pt-8'
      )}
    >
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">{children}</div>
    </div>,
    document.body
  )
}
