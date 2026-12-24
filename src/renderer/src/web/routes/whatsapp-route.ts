/** The Dev-only port that serves wacrm, the WhatsApp app (config/scripts/whatsapp/wacrm-host.mjs). */
const WHATSAPP_PORT = 16795

/** WhatsApp runs beside Orca Dev only, so Build never offers the page. */
export function whatsappEnabled(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.querySelector('meta[name="orca-crm-gated"][content="dev"]') !== null
  )
}

export function whatsappOrigin(location: Pick<Location, 'protocol' | 'hostname'>): string {
  return `${location.protocol}//${location.hostname}:${WHATSAPP_PORT}`
}
