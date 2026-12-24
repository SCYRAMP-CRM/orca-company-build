import type { Row } from './agents-values'

export const AGENT_MEMORY_ROWS = `
    SELECT i.bot_id, i.owner_user_id, i.template_id, i.template_version, i.legacy, v.memory,
      e.state, e.view_json
    FROM agents_instance i
    LEFT JOIN agents_template_version v ON v.template_id = i.template_id AND v.version = i.template_version
    LEFT JOIN agents_instance_exec e ON e.instance_id = i.bot_id
    WHERE i.gone = 0`

/** Host snapshots and direct worker reads must agree on the exact applied template version. */
export function memoryAllowed(row: Row): boolean {
  if (row.template_id != null && row.memory !== 'own' && row.memory !== 'shared-floor') {
    return false
  }
  if (row.legacy === 1) {
    return true
  }
  if (row.state !== 'applied' || typeof row.view_json !== 'string') {
    return false
  }
  try {
    const view: unknown = JSON.parse(row.view_json)
    return (
      !!view &&
      typeof view === 'object' &&
      'memory' in view &&
      view.memory === 'own' &&
      'templateId' in view &&
      view.templateId === row.template_id &&
      'templateVersion' in view &&
      view.templateVersion === row.template_version
    )
  } catch {
    return false
  }
}
