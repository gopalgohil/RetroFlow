// Permission catalog for the Roles & Permissions module.
// Keys look like "<module>.<action>" (e.g. "members.change_role").
// Enforced app-wide through services/permission.service.js.

export const CRUD_ACTIONS = ['list', 'view', 'create', 'update', 'delete'];

export const ACTION_LABELS = {
  list: 'List',
  view: 'View',
  create: 'Create',
  update: 'Update',
  delete: 'Delete',
  archive: 'Archive',
  start: 'Start',
  complete: 'Complete',
  share: 'Share / Invite',
  end_session: 'End Session',
  edit_others: "Edit Others' Cards",
  delete_others: "Delete Others' Cards",
  move: 'Move / Reorder',
  assign: 'Assign',
  mark_done: 'Mark Done',
  export: 'Export to Sprint',
  export_csv: 'Download CSV',
  change_role: 'Change Role',
};

export const PERMISSION_MODULES = [
  { key: 'dashboard', label: 'Dashboard & Overview', icon: 'dashboard', actions: ['list', 'view'], extras: [] },
  { key: 'projects', label: 'Projects', icon: 'projects', actions: CRUD_ACTIONS, extras: ['archive'] },
  { key: 'sprints', label: 'Sprints & Cadence', icon: 'sprints', actions: CRUD_ACTIONS, extras: ['start', 'complete'] },
  { key: 'retros', label: 'Retrospective Sessions', icon: 'retros', actions: CRUD_ACTIONS, extras: ['share', 'end_session'] },
  { key: 'cards', label: 'Retro Sticky Cards', icon: 'cards', actions: CRUD_ACTIONS, extras: ['edit_others', 'delete_others', 'move', 'assign'] },
  { key: 'action_items', label: 'Action Items & Backlog', icon: 'action_items', actions: CRUD_ACTIONS, extras: ['mark_done', 'export', 'export_csv'] },
  { key: 'members', label: 'Team Members & Invites', icon: 'members', actions: CRUD_ACTIONS, extras: ['change_role'] },
  { key: 'analytics', label: 'Retro Analytics & Insights', icon: 'analytics', actions: ['list', 'view'], extras: [] },
];

export const ALL_PERMISSION_KEYS = PERMISSION_MODULES.flatMap((m) =>
  [...m.actions, ...m.extras].map((a) => `${m.key}.${a}`)
);

const ALL_KEYS_SET = new Set(ALL_PERMISSION_KEYS);
export const isValidPermissionKey = (key) => ALL_KEYS_SET.has(key);

// Helpers to build default role permission lists
const allOf = (moduleKey) => {
  const m = PERMISSION_MODULES.find((x) => x.key === moduleKey);
  return [...m.actions, ...m.extras].map((a) => `${moduleKey}.${a}`);
};
const pick = (moduleKey, actions) => actions.map((a) => `${moduleKey}.${a}`);

const MEMBER_BASE = [
  ...pick('dashboard', ['list', 'view']),
  ...pick('projects', ['list', 'view']),
  ...pick('sprints', ['list', 'view']),
  ...pick('retros', ['list', 'view']),
  ...pick('cards', ['list', 'view', 'create', 'update', 'delete']),
  ...pick('action_items', ['list', 'view', 'update']),
  ...pick('members', ['list', 'view']),
];

// Default system roles, mirroring how the app behaves today.
export const SYSTEM_ROLES = [
  {
    name: 'admin',
    label: 'Super Admin',
    type: 'super_admin',
    description: 'Full access to every module. Locked and cannot be edited.',
    permissions: ALL_PERMISSION_KEYS,
  },
  {
    name: 'manager',
    label: 'Project Manager',
    type: 'system',
    description: 'Runs projects end to end, manages team roles and members.',
    permissions: [
      ...allOf('dashboard'),
      ...allOf('projects'),
      ...allOf('sprints'),
      ...allOf('retros'),
      ...allOf('cards'),
      ...allOf('action_items'),
      ...allOf('members'),
      ...allOf('analytics'),
    ],
  },
  {
    name: 'project_lead',
    label: 'Project Lead',
    type: 'system',
    description: 'Runs sprints and retros; can add members but not change roles or remove members.',
    permissions: [
      ...allOf('dashboard'),
      ...pick('projects', ['list', 'view']),
      ...pick('sprints', ['list', 'view', 'create', 'update', 'start', 'complete']),
      ...allOf('retros'),
      ...allOf('cards'),
      ...pick('action_items', ['list', 'view', 'create', 'update', 'delete', 'export']),
      ...pick('members', ['list', 'view', 'create']),
    ],
  },
  {
    name: 'developer',
    label: 'Developer',
    type: 'system',
    description: 'Adds feedback, votes and updates own action items.',
    permissions: MEMBER_BASE,
  },
  {
    name: 'qa_engineer',
    label: 'QA',
    type: 'system',
    description: 'Adds feedback, votes and updates own action items.',
    permissions: MEMBER_BASE,
  },
  {
    name: 'devops',
    label: 'DevOps',
    type: 'system',
    description: 'Adds feedback, votes and updates own action items.',
    permissions: MEMBER_BASE,
  },
  {
    name: 'pending_approval',
    label: 'Pending Approval',
    type: 'system',
    description: 'Registered users waiting for Admin approval. No access.',
    permissions: [],
  },
];

export default {
  PERMISSION_MODULES,
  ACTION_LABELS,
  ALL_PERMISSION_KEYS,
  SYSTEM_ROLES,
  isValidPermissionKey,
};
