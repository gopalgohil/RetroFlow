
export type ProjectType = 'scrum' | 'kanban';
export type SprintCadence = '1_week' | '2_weeks' | '3_weeks' | 'custom';
export type ProjectHealthStatus = 'on_track' | 'at_risk' | 'delayed';
// Built-in roles, plus any custom role label created on the Roles & Permissions page.
export type ProjectMemberRole =
  | 'Manager'
  | 'Developer'
  | 'QA'
  | 'QA / Tester'
  | 'DevOps'
  | 'Project Lead'
  | (string & {});

export interface ProjectMember {
  id: string;
  name: string;
  email: string;
  role: ProjectMemberRole;
  avatar?: string;
  joinedAt?: string;
}

export interface BacklogItem {
  id: string;
  projectId?: string | null;
  sprintId?: string | null; 
  title: string;
  description?: string;
  type: 'story' | 'task' | 'bug' | 'action_item';
  priority: 'low' | 'medium' | 'high' | 'critical';
  status: 'todo' | 'in_progress' | 'in_review' | 'done';
  dueDate?: string | null;
  storyPoints?: number;
  assignee?: {
    name: string;
    avatar?: string;
    email?: string;
  };
  sourceRetroId?: string;
  sourceRetroTitle?: string;
  givenBy?: string;
  managerName?: string;
  managerEmail?: string;
  completedAt?: string | null;
  completedBy?: string | null;
  /** When the item entered In Progress / In Review (cleared when moved back). */
  inProgressAt?: string | null;
  inReviewAt?: string | null;
  createdAt: string;
  assignedAt?: string;
}

export interface EnrichedActionItem extends BacklogItem {
  projectKey?: string;
  projectName?: string;
  sprintName?: string;
  sprintStatus?: string;
  sourceRetroShareToken?: string;
  isDirectRetroCard?: boolean;
  /** Stable per-project number, e.g. 12 */
  itemNumber?: number;
  /** Stable display id, e.g. "MOLT-12" */
  itemKey?: string;
}

export interface Sprint {
  id: string;
  projectId: string;
  name: string;
  number: number;
  status: 'active' | 'pending' | 'completed' | 'upcoming';
  startDate: string;
  endDate: string;
  goal: string;
  daysLeft: number;
  totalStoryPoints: number;
  completedStoryPoints: number;
  openBlockers: number;
  items: BacklogItem[];
  retrospectiveId?: string;
}

export interface ProjectRetroLink {
  id: string;
  shareToken: string;
  title: string;
  scheduledDate: string;
  startDate?: string | null;
  endDate?: string | null;
  status: 'active' | 'completed' | 'draft';
  sprintName?: string;
  topicsCount: number;
  cardsCount: number;
  actionItemsCount: number;
  /** Action cards on the retro board that nobody owns yet (not in any sprint backlog). */
  unassignedCardsCount?: number;
  actionItemsExported?: boolean;
}

export interface VelocityMetric {
  sprintName: string;
  committedPoints: number;
  completedPoints: number;
}

export interface Project {
  id: string;
  /** Effective permission keys of the current user in this project (sent by the server). */
  myPermissions?: string[];
  name: string;
  key: string;
  description?: string;
  type: ProjectType;
  healthStatus: ProjectHealthStatus;
  cadence: SprintCadence;
  customCadenceDays?: number;
  isArchived?: boolean;
  autoMonthlyRetro?: boolean;
  lead: {
    id: string;
    name: string;
    email: string;
    avatar: string;
  };
  members: ProjectMember[];
  activeSprint?: Sprint;
  sprints: Sprint[];
  retrospectives: ProjectRetroLink[];
  velocityHistory: VelocityMetric[];
  createdBy?: any;
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectPayload {
  name: string;
  key: string;
  description?: string;
  type: ProjectType;
  leadId?: string;
  lead?: {
    id?: string;
    name: string;
    email: string;
    role?: ProjectMemberRole;
    avatar?: string;
  };
  members: Array<{
    name: string;
    email: string;
    role: ProjectMemberRole;
  }>;
  cadence: SprintCadence;
  customCadenceDays?: number;
  autoMonthlyRetro?: boolean;
}
