import Role from '../models/Role.js';
import Project from '../models/Project.js';
import { isSuperAdmin } from '../config/admin.config.js';
import { ALL_PERMISSION_KEYS } from '../config/permissions.config.js';

// Dynamic permission engine.
// Every permission check in the app goes through here. Role → permission mapping is read
// from the Role collection (edited by the Super Admin on the Roles & Permissions page),
// so ticking a checkbox there changes access across the app.
//
// - Workspace Admins always have every permission.
// - Inside a project, the user's role in THAT project decides (project.members[].role).
// - Outside a project, the workspace role assigned by an Admin (User.projectRole) decides.

const CACHE_TTL_MS = 30 * 1000;

const norm = (v) => (v || '').toString().toLowerCase().trim();

// Role strings stored on users/members (e.g. "Manager", "QA") → Role.name
const ROLE_ALIASES = {
  manager: 'manager',
  'project manager': 'manager',
  'project lead': 'project_lead',
  'team lead': 'project_lead',
  'tech lead': 'project_lead',
  lead: 'project_lead',
  developer: 'developer',
  qa: 'qa_engineer',
  'qa engineer': 'qa_engineer',
  'qa / tester': 'qa_engineer',
  tester: 'qa_engineer',
  devops: 'devops',
  'devops engineer': 'devops',
  pending: 'pending_approval',
  'pending approval': 'pending_approval',
};

const DEFAULT_ROLE = 'developer';

// Roles that are never picked from a role dropdown.
const NON_ASSIGNABLE = new Set(['admin', 'pending_approval']);

// Built-in roles → the role string already stored on members and users.
const SYSTEM_ROLE_VALUES = [
  ['manager', 'Manager'],
  ['project_lead', 'Project Lead'],
  ['developer', 'Developer'],
  ['qa_engineer', 'QA'],
  ['devops', 'DevOps'],
];
const toSlug = (s) => norm(s).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

class PermissionService {
  constructor() {
    this.cache = null; // { byName: Map, byLabel: Map, loadedAt }
    this.loading = null;
  }

  invalidate() {
    this.cache = null;
  }

  async loadRoles() {
    if (this.cache && Date.now() - this.cache.loadedAt < CACHE_TTL_MS) return this.cache;
    if (!this.loading) {
      this.loading = (async () => {
        // Lazy import avoids a circular import (role.service → permission.service).
        const { default: roleService } = await import('./role.service.js');
        await roleService.ensureSystemRoles();
        const roles = await Role.find({}, 'name label type permissions createdAt').lean();
        const byName = new Map();
        const byLabel = new Map();
        const labelToName = new Map();
        for (const r of roles) {
          const perms = new Set(r.permissions || []);
          byName.set(r.name, perms);
          byLabel.set(norm(r.label), perms);
          labelToName.set(norm(r.label), r.name);
        }
        this.cache = { byName, byLabel, labelToName, roles, loadedAt: Date.now() };
        return this.cache;
      })().finally(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }

  /**
   * Role.name a role string resolves to ("QA" → "qa_engineer", "Scrum Master" → "scrum_master"),
   * or null when it matches no role. Unlike permissionsForRoleString there is no Developer fallback.
   */
  async resolveRoleName(roleString) {
    const { byName, labelToName } = await this.loadRoles();
    const r = norm(roleString);
    if (!r) return null;
    const aliased = ROLE_ALIASES[r];
    if (aliased && byName.has(aliased)) return aliased;
    if (byName.has(toSlug(r))) return toSlug(r);
    return labelToName.get(r) || null;
  }

  /** True when the string names a role that can be given to a member (not Admin / Pending). */
  async isAssignableRole(roleString) {
    const name = await this.resolveRoleName(roleString);
    return Boolean(name) && !NON_ASSIGNABLE.has(name);
  }

  /**
   * Roles that can be given to members, with the string to store for each. Built-in roles keep
   * the strings already stored on members ("Manager", "QA"...); custom roles store their label.
   */
  async assignableRoles() {
    const { roles } = await this.loadRoles();
    const order = SYSTEM_ROLE_VALUES.map(([name]) => name);
    return roles
      .filter((r) => !NON_ASSIGNABLE.has(r.name))
      .map((r) => {
        const sys = SYSTEM_ROLE_VALUES.find(([name]) => name === r.name);
        return { name: r.name, label: r.label, type: r.type, value: sys ? sys[1] : r.label, createdAt: r.createdAt };
      })
      .sort((a, b) => {
        const ia = order.indexOf(a.name);
        const ib = order.indexOf(b.name);
        if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        return new Date(a.createdAt) - new Date(b.createdAt);
      })
      .map(({ createdAt, ...rest }) => rest);
  }

  /** Throws 400 when the role string is not a role that can be given to a member. */
  async assertAssignableRole(roleString) {
    if (!(await this.isAssignableRole(roleString))) {
      const err = new Error(`"${(roleString || '').toString().trim()}" is not a valid role. Pick a role from the Roles & Permissions list.`);
      err.statusCode = 400;
      throw err;
    }
  }

  isAdmin(user) {
    return Boolean(user) && (norm(user.role) === 'admin' || isSuperAdmin(norm(user.email)));
  }

  /** Permission set for a role string such as "Manager", "QA" or a custom role label/name. */
  async permissionsForRoleString(roleString) {
    const { byName, byLabel } = await this.loadRoles();
    const r = norm(roleString);
    const aliased = ROLE_ALIASES[r];
    return (
      (aliased && byName.get(aliased)) ||
      byName.get(toSlug(r)) ||
      byLabel.get(r) ||
      byName.get(DEFAULT_ROLE) ||
      new Set()
    );
  }

  /** Role string of the user inside this project, or null if they are not part of it. */
  projectRoleOf(project, user) {
    const email = norm(user?.email);
    if (!project || !email) return null;
    const member = (project.members || []).find((m) => norm(m.email) === email);
    if (member?.role) return member.role;
    if (norm(project.lead?.email) === email) return 'Manager'; // designated lead with no explicit role
    if (member) return DEFAULT_ROLE;
    return null;
  }

  workspaceRoleOf(user) {
    if (!user) return null;
    const pending = user.status === 'pending' || (user.isApproved === false && user.status !== 'approved');
    if (pending) return 'pending_approval';
    return user.projectRole && user.projectRole !== 'Unassigned' ? user.projectRole : DEFAULT_ROLE;
  }

  /**
   * Admins may hand out any role. Anyone who can change member roles (a Project Manager) may hand out
   * "Project Lead", but never "Manager" (that stays with Admins).
   */
  async canGrantLeadRole(user, project = null) {
    if (this.isAdmin(user)) return true;
    if (await this.hasWorkspacePermission(user, 'members.change_role')) return true;
    return Boolean(project) && (await this.hasProjectPermission(project, user, 'members.change_role'));
  }

  /** Workspace-level check (actions not tied to one project: create project, analytics...). */
  async hasWorkspacePermission(user, key) {
    if (!user) return false;
    if (this.isAdmin(user)) return true;
    const perms = await this.permissionsForRoleString(this.workspaceRoleOf(user));
    return perms.has(key);
  }

  /** Project-level check. Non-members get no project permissions (Admins get all). */
  async hasProjectPermission(project, user, key) {
    if (!user) return false;
    if (this.isAdmin(user)) return true;
    const roleString = this.projectRoleOf(project, user);
    if (!roleString) return false;
    const perms = await this.permissionsForRoleString(roleString);
    return perms.has(key);
  }

  /** True if the user's workspace role OR their role in any of their projects grants the key. */
  async hasPermissionAnywhere(user, key) {
    if (await this.hasWorkspacePermission(user, key)) return true;
    const email = norm(user?.email);
    if (!email) return false;
    const rx = new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    const projects = await Project.find(
      { $or: [{ 'members.email': rx }, { 'lead.email': rx }] },
      'lead members'
    ).lean();
    for (const p of projects) {
      if (await this.hasProjectPermission(p, user, key)) return true;
    }
    return false;
  }

  /**
   * Retro board check: project members use their project role, other signed-in participants
   * (invited from outside the project) use their workspace role.
   */
  async hasBoardPermission(project, user, key) {
    if (!user) return false;
    if (this.isAdmin(user)) return true;
    if (project && this.projectRoleOf(project, user)) {
      return this.hasProjectPermission(project, user, key);
    }
    return this.hasWorkspacePermission(user, key);
  }

  /** Throws 403 when the user lacks the project permission. */
  async assertProjectPermission(project, user, key, message) {
    if (!user) {
      const err = new Error('Access Denied: You must be logged in to perform this action.');
      err.statusCode = 403;
      throw err;
    }
    if (!(await this.hasProjectPermission(project, user, key))) {
      const err = new Error(message || `Access Denied: Your role does not have the "${key}" permission in this project.`);
      err.statusCode = 403;
      throw err;
    }
  }

  async assertWorkspacePermission(user, key, message) {
    if (!(await this.hasWorkspacePermission(user, key))) {
      const err = new Error(message || `Access Denied: Your role does not have the "${key}" permission.`);
      err.statusCode = 403;
      throw err;
    }
  }

  /** Full permission list for the UI (workspace scope). */
  async workspacePermissionList(user) {
    if (!user) return [];
    if (this.isAdmin(user)) return ALL_PERMISSION_KEYS;
    return Array.from(await this.permissionsForRoleString(this.workspaceRoleOf(user)));
  }

  /**
   * Union of the workspace role and every project role the user holds. The UI uses this for
   * workspace-level screens (sidebar, create project, analytics), matching hasPermissionAnywhere.
   */
  async anywherePermissionList(user) {
    if (!user) return [];
    if (this.isAdmin(user)) return ALL_PERMISSION_KEYS;
    const all = new Set(await this.permissionsForRoleString(this.workspaceRoleOf(user)));
    const email = norm(user.email);
    if (email) {
      const rx = new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      const projects = await Project.find({ $or: [{ 'members.email': rx }, { 'lead.email': rx }] }, 'lead members').lean();
      for (const p of projects) {
        const roleString = this.projectRoleOf(p, user);
        if (roleString) (await this.permissionsForRoleString(roleString)).forEach((k) => all.add(k));
      }
    }
    return Array.from(all);
  }

  /** Permission list for a retro board (project role if a member, else workspace role). */
  async boardPermissionList(retro, user) {
    if (!user) return [];
    if (this.isAdmin(user)) return ALL_PERMISSION_KEYS;
    const pid = retro?.projectId && typeof retro.projectId === 'object' ? retro.projectId._id : retro?.projectId;
    const or = [
      ...(pid ? [{ _id: pid }] : []),
      ...(retro?.projectKey ? [{ key: retro.projectKey }] : []),
      ...(retro?.shareToken ? [{ 'retrospectives.shareToken': retro.shareToken }] : []),
    ];
    const project = or.length ? await Project.findOne({ $or: or }, 'lead members').lean() : null;
    if (project && this.projectRoleOf(project, user)) return this.projectPermissionList(project, user);
    return this.workspacePermissionList(user);
  }

  /** Full permission list for the UI (project scope). */
  async projectPermissionList(project, user) {
    if (!user) return [];
    if (this.isAdmin(user)) return ALL_PERMISSION_KEYS;
    const roleString = this.projectRoleOf(project, user);
    if (!roleString) return [];
    return Array.from(await this.permissionsForRoleString(roleString));
  }
}

export const permissionService = new PermissionService();
export default permissionService;
