import { isWebClientLocation } from '../platform/web-client-location'
import { DEFAULT_APP_FONT_FAMILY } from '../../../../shared/app-lifecycle/appearance/app-font-family'
import { fontFamilyListBuilder } from '../../../../shared/styles/font-family-list'

const APP_FONT_FALLBACKS = [
  DEFAULT_APP_FONT_FAMILY,
  '-apple-system',
  'BlinkMacSystemFont',
  'Segoe UI',
  'sans-serif'
] as const

export const buildAppFontFamily = fontFamilyListBuilder(APP_FONT_FALLBACKS)

/** The shared settings store serializes its default as Geist, even without a user override. */
export function defaultUiFamily(): string {
  return isWebClientLocation() ? 'Space Grotesk' : DEFAULT_APP_FONT_FAMILY
}

export function uiFamily(value: string | undefined): string {
  if (!isWebClientLocation()) {
    return value ?? ''
  }
  const name = value?.trim()
  return !name || name.toLowerCase() === DEFAULT_APP_FONT_FAMILY.toLowerCase()
    ? defaultUiFamily()
    : name
}
