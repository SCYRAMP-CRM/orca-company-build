import { isPhoneLayout } from '@/lib/phone-layout/phone-layout'
import { webViewMode } from '@/lib/phone-layout/web-view-window'

// The host card includes 4px of top padding. Phone controls are 44px tall.
const desktopHeaders = { group: 28, host: 36 }
const phoneHeaders = { group: 44, host: 48 }

export function sidebarHeaderHeights(): typeof desktopHeaders {
  if (!isPhoneLayout()) {
    return desktopHeaders
  }
  if (webViewMode() !== 'narrow') {
    return phoneHeaders
  }
  // Mirror the drawer's --orca-touch-size when measuring the virtual sticky slots.
  const scale = Math.max(0.1, window.visualViewport?.scale || 1)
  const group = Math.ceil(44 / scale)
  return { group, host: group + 4 }
}
