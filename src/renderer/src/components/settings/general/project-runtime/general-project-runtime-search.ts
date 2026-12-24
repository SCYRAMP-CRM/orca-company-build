import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translateSearchKeyword } from '../../search/settings-search-keywords'

export const getGeneralFloorRuntimeSearchEntries = createLocalizedCatalog(() => [
  {
    title: translate('auto.components.settings.general.search.a361519c97', 'Default floor runtime'),
    description: translate(
      'auto.components.settings.general.search.defaultProjectRuntimeDescription',
      'Choose the runtime inherited by local Windows floors.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.general.search.projectRuntime',
        'floor runtime'
      ),
      ...translateSearchKeyword('auto.components.settings.general.search.runtime', 'runtime'),
      ...translateSearchKeyword(
        'auto.components.settings.general.search.windowsHost',
        'windows host'
      ),
      ...translateSearchKeyword('auto.components.settings.general.search.wsl', 'wsl'),
      ...translateSearchKeyword('auto.components.settings.general.search.distro', 'distro'),
      ...translateSearchKeyword('auto.components.settings.general.search.execution', 'execution')
    ]
  }
])
