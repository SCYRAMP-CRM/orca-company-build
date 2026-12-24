// Floor is the canonical name for what older Orca builds call a Project: the container that groups
// workspaces, their chats and the bots assigned to it. A Floor keeps its Project id. The CRM Project
// is a different entity and is not renamed here.
export type {
  Floor,
  FloorCreateArgs,
  FloorUpdateArgs,
  FloorHostSetup
} from '../project/project-types'
export type { FloorConfig, FloorMember } from '../project/project-config-types'
export type { FloorGroup } from '../project/groups/project-group-types'

/** The same opaque string a Project id always was; never derived from a name. */
export type FloorId = string
