import Project from '../models/Project.js';
import { isSuperAdmin } from '../config/admin.config.js';

// Per-project role helpers.
// A user's Manager/Lead rights come only from the project they act on (project.members[].role
// or project.lead), never from the global User.role / User.projectRole field, which only holds
// the last role they were given in some project.

const norm = (v) => (v || '').toString().toLowerCase().trim();

export const isWorkspaceAdmin = (user) =>
  Boolean(user) && (norm(user.role) === 'admin' || isSuperAdmin(norm(user.email)));

/** Lower-cased role of the user inside this project ('' when not a member). */
export const getProjectRoleOf = (project, user) => {
  const email = norm(user?.email);
  if (!project || !email) return '';
  const member = (project.members || []).find((m) => norm(m.email) === email);
  return norm(member?.role);
};

const isDesignatedLead = (project, user) => {
  const email = norm(user?.email);
  return Boolean(email) && norm(project?.lead?.email) === email;
};

/** Manager or Project Lead of this specific project. */
export const isProjectManagerOrLead = (project, user) => {
  if (!project || !user) return false;
  const role = getProjectRoleOf(project, user);
  return role.includes('manager') || role.includes('lead') || isDesignatedLead(project, user);
};

/** Manager of this specific project (a designated lead with no explicit member role also counts). */
export const isProjectManager = (project, user) => {
  if (!project || !user) return false;
  const role = getProjectRoleOf(project, user);
  return role.includes('manager') || (!role && isDesignatedLead(project, user));
};

const emailRegex = (email) => new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

/** True when the user is Manager/Lead in at least one project (for actions not tied to a project). */
export const isManagerOrLeadInAnyProject = async (user) => {
  const email = norm(user?.email);
  if (!email) return false;
  const emailRx = emailRegex(email);
  const found = await Project.exists({
    $or: [
      { 'lead.email': emailRx },
      { members: { $elemMatch: { email: emailRx, role: { $regex: /manager|lead/i } } } },
    ],
  });
  return Boolean(found);
};

/** True when the user is a Manager in at least one project. */
export const isManagerInAnyProject = async (user) => {
  const email = norm(user?.email);
  if (!email) return false;
  const found = await Project.exists({
    members: { $elemMatch: { email: emailRegex(email), role: { $regex: /manager/i } } },
  });
  return Boolean(found);
};

export default {
  isWorkspaceAdmin,
  getProjectRoleOf,
  isProjectManagerOrLead,
  isProjectManager,
  isManagerOrLeadInAnyProject,
  isManagerInAnyProject,
};
