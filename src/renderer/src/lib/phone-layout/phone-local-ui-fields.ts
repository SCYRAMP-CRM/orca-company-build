import { isPhoneLayout } from './phone-layout'

/** Saved fields a phone-layout client keeps to itself: its panels are drawers, not the desktop's choice. */
export const PHONE_LOCAL_UI_FIELDS = ['rightSidebarOpen'] as const

/** Drops the phone-local fields from a host update while the phone layout is active; other clients pass through. */
export function omitPhoneLocalUiFields<T extends { rightSidebarOpen?: unknown }>(
  updates: T,
  phone = isPhoneLayout()
): Omit<T, 'rightSidebarOpen'> {
  if (!phone) {
    return updates
  }
  const { rightSidebarOpen: _phoneLocal, ...rest } = updates
  return rest
}
