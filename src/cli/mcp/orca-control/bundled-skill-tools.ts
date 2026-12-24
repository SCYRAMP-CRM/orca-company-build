import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { RuntimeClient } from '../../runtime/client'
import { loadCanonicalGuides, requireTopic } from '../../skills/bundled-skill-guide-table'
import {
  createHostGate,
  requireReference,
  servedReferences
} from '../../skills/skill-guide-host-gate'
import { readOnly, toolResult } from './result'

export function registerBundledSkillTools(server: McpServer, client: RuntimeClient): void {
  server.registerTool(
    'get_skill_guide',
    {
      description: 'Read an Orca bundled skill guide or one of its host-enabled references.',
      inputSchema: z.strictObject({
        name: z.string().trim().min(1).describe('Bundled skill name or supported former name'),
        reference: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Reference identifier from the guide')
      }),
      annotations: readOnly
    },
    ({ name, reference }) =>
      toolResult(async () => {
        const guide = requireTopic(name, await loadCanonicalGuides())
        const gate = createHostGate(client)
        if (reference !== undefined) {
          const document = await requireReference(guide, reference, gate)
          return { name: guide.name, reference: document.name, markdown: document.markdown }
        }

        return {
          name: guide.name,
          markdown: await gate(guide.markdown),
          references:
            guide.references.length > 0
              ? (await servedReferences(guide, gate)).map((document) => document.name)
              : []
        }
      })
  )
}
