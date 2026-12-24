import type { Translate } from '@/i18n/use-translate'
import type { CatalogFeature } from './web-feature-catalog'

export function samCrmFeatures(t: Translate): CatalogFeature[] {
  return [
    {
      path: '/contacts',
      title: t('web.features.samCrm.contacts', 'Contacts and clients'),
      description: t(
        'web.features.samCrm.contactsDescription',
        'Manage contacts, clients, leads, deals, companies and vendors.'
      )
    },
    {
      path: '/projects',
      title: t('web.features.samCrm.projects', 'Projects and tasks'),
      description: t(
        'web.features.samCrm.projectsDescription',
        'Track projects, tasks, subtasks, milestones, shares and attachments.'
      )
    },
    {
      path: '/goals',
      title: t('web.features.samCrm.goals', 'Goals and reports'),
      description: t(
        'web.features.samCrm.goalsDescription',
        'Plan goals and review team, weekly and monthly reports.'
      )
    },
    {
      path: '/services',
      title: t('web.features.samCrm.services', 'Products and services'),
      description: t(
        'web.features.samCrm.servicesDescription',
        'Manage services, service teams, scope of work and business models.'
      )
    },
    {
      path: '/finance-dashboard',
      title: t('web.features.samCrm.finance', 'Finance and banking'),
      description: t(
        'web.features.samCrm.financeDescription',
        'Review transactions, bank statements, ledgers, expenses and recurring payments.'
      )
    },
    {
      path: '/invoice-builder',
      title: t('web.features.samCrm.invoices', 'Invoices'),
      description: t(
        'web.features.samCrm.invoicesDescription',
        'Create invoices and export them to PDF.'
      )
    },
    {
      path: '/sops',
      title: t('web.features.samCrm.sops', 'Procedures and SOP runs'),
      description: t(
        'web.features.samCrm.sopsDescription',
        'Browse, maintain and track standard operating procedures.'
      )
    },
    {
      path: '/knowledge-bank',
      title: t('web.features.samCrm.knowledge', 'Knowledge and documents'),
      description: t(
        'web.features.samCrm.knowledgeDescription',
        'Open the knowledge bank, wiki pages, drawings and Source of Truth.'
      )
    },
    {
      path: '/org-members',
      title: t('web.features.samCrm.members', 'Organization and access'),
      description: t(
        'web.features.samCrm.membersDescription',
        'Review members, departments, branches, hierarchy and project access.'
      )
    },
    {
      path: '/discussions',
      title: t('web.features.samCrm.discussions', 'Discussions and notes'),
      description: t(
        'web.features.samCrm.discussionsDescription',
        'Read and contribute to CRM discussions, questions and notes.'
      )
    },
    {
      path: '/mcp-handled',
      title: t('web.features.samCrm.mcp', 'MCP run library'),
      description: t(
        'web.features.samCrm.mcpDescription',
        'Browse definitions, execution reports, usage and tutorials.'
      )
    },
    {
      path: '/attendance',
      title: t('web.features.samCrm.attendance', 'Attendance'),
      description: t(
        'web.features.samCrm.attendanceDescription',
        'Review attendance, check in and request attendance corrections.'
      )
    }
  ].map(({ path, title, description }) => ({
    id: `sam-crm:${path.slice(1)}`,
    source: 'web',
    group: 'crm',
    status: 'available',
    destination: { route: 'crm', samCrm: path },
    title,
    description
  }))
}
