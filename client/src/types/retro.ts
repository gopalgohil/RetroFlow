
export interface RetroTopic {
  topicId: string;
  title: string;
  description: string;
  icon: string;
  color: string;
  order: number;
}

export interface RetroCard {
  cardId: string;
  topicId: string;
  text: string;
  author: string;
  authorEmail?: string;
  votes: number;
  voters?: string[];
  assignedTo?: {
    name: string;
    email?: string;
    avatar?: string;
  } | null;
  assignedSprintName?: string | null;
  isExportedToActionItems?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface StickyCard extends RetroCard {
  id: string;
  hasVoted?: boolean;
}

export interface RetroBoard {
  /** Effective permission keys of the current user on this board (sent by the server). */
  myPermissions?: string[];
  _id: string;
  title: string;
  description?: string;
  scheduledDate: string;
  startDate?: string | null;
  endDate?: string | null;
  status: 'draft' | 'active' | 'completed';
  shareToken: string;
  approvalRequired: boolean;
  revealMode: boolean;
  votingLimit: number;
  backgroundTheme: 'sailboat' | 'standard' | 'space' | 'mountain' | 'minimal';
  topics: RetroTopic[];
  cards?: RetroCard[];
  approvedMembers: string[];
  projectId?: string;
  projectKey?: string;
  sprintId?: string;
  sprintName?: string;
  isProjectScoped?: boolean;
  createdBy?: {
    _id: string;
    name: string;
    email: string;
  };
  project?: {
    lead?: { name: string; email: string; avatar?: string };
    members?: Array<{ id?: string; name: string; email: string; role: string; avatar?: string }>;
    key?: string;
    name?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface CreateRetroPayload {
  title: string;
  description?: string;
  scheduledDate?: string;
  startDate?: string | null;
  endDate?: string | null;
  status?: 'draft' | 'active' | 'completed';
  approvalRequired?: boolean;
  revealMode?: boolean;
  votingLimit?: number;
  backgroundTheme?: 'sailboat' | 'standard' | 'space' | 'mountain' | 'minimal';
  topics: RetroTopic[];
  approvedMembers?: string[];
  projectId?: string;
  projectKey?: string;
  sprintId?: string;
  sprintName?: string;
  isProjectScoped?: boolean;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'active' | 'pending' | 'whitelisted' | 'unverified' | 'approved' | 'rejected';
  isWhitelisted: boolean;
  isApproved?: boolean;
  joinedAt: string;
  avatar?: string;
  projectRole?: string;
  projectsCount?: number;
  projectNames?: string[];
  isPrimaryLead?: boolean;
  /** Last authenticated activity (falls back to last sign-in), ISO date */
  lastActiveAt?: string | null;
  hasLoggedIn?: boolean;
}

export interface WorkspaceSettingsData {
  _id?: string;
  userId?: string;
  workspaceName: string;
  organizationName: string;
  defaultVotingLimit: number;
  allowAnonymousFeedback: boolean;
  timerDefaultMinutes: number;
  enableSlackNotifications: boolean;
  createdAt?: string;
  updatedAt?: string;
}

