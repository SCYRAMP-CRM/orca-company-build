import { translate } from '@/i18n/i18n'

export function translateFloorOptionDetail(detail: string): string {
  return detail === 'Floor'
    ? translate('auto.components.new.workspace.ProjectCombobox.projectDetail', 'Floor')
    : detail
}
