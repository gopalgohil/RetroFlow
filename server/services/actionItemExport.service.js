import mongoose from 'mongoose';
import Project from '../models/Project.js';
import permissionService from './permission.service.js';

const EXPORT_KEY = 'action_items.export_csv';
const TZ = process.env.CSV_TIMEZONE || process.env.CRON_TIMEZONE || 'Asia/Kolkata';

const HEADERS = [
  'Project',
  'Manager',
  'Retro Name',
  'Retro Start Date',
  'Retro End Date',
  'Action Item',
  'Action Item Assignee',
  'Role',
  'Priority',
  'Status',
  'Due Date',
  'In Progress Date',
  'In Review Date',
  'Done Date',
  'Overdue',
];

const STATUS_LABELS = { todo: 'To Do', in_progress: 'In Progress', in_review: 'In Review', done: 'Done' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const norm = (v) => (v || '').toString().toLowerCase().trim();

/** "YYYY-MM-DD" for a Date (in the report timezone) or a date string; null when unusable. */
function dayKey(value) {
  if (!value) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  const d = new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-CA', { timeZone: TZ });
}

/** "03-Aug-2026" */
function fmtDay(key) {
  if (!key) return '';
  const [y, m, d] = key.split('-');
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
}

// Cells starting with = + - @ are read as formulas by Excel/Sheets, so they are prefixed with '.
function cell(value) {
  let v = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function overdue(dueKey, doneKey, status, todayKey) {
  if (!dueKey) return 'No';
  if (status === 'done') return doneKey && doneKey > dueKey ? 'Yes' : 'No';
  return todayKey > dueKey ? 'Yes' : 'No';
}

class ActionItemExportService {
  async roleLabeller() {
    const { roles } = await permissionService.loadRoles();
    const labels = new Map(roles.map((r) => [r.name, r.label]));
    const cache = new Map(); // each distinct role string is resolved once per export
    return async (roleString) => {
      if (!roleString) return '';
      if (norm(roleString) === 'admin') return 'Super Admin';
      if (cache.has(roleString)) return cache.get(roleString);
      const name = await permissionService.resolveRoleName(roleString);
      const label = (name && labels.get(name)) || roleString;
      cache.set(roleString, label);
      return label;
    };
  }

  async rowsForProject(project, roleLabel, todayKey) {
    const members = project.members || [];
    const manager =
      members.find((m) => norm(m.role).includes('manager')) ||
      members.find((m) => norm(m.role).includes('lead')) ||
      project.lead;
    const defaultManager = manager?.name || project.lead?.name || '';

    const retroByRef = new Map();
    for (const r of project.retrospectives || []) {
      if (r.id) retroByRef.set(String(r.id), r);
      if (r.shareToken) retroByRef.set(String(r.shareToken), r);
    }

    const rows = [];
    for (const sprint of project.sprints || []) {
      for (const it of sprint.items || []) {
        if (it.type !== 'action_item' && !it.sourceRetroId) continue;
        const retro = it.sourceRetroId ? retroByRef.get(String(it.sourceRetroId)) : null;
        const member = members.find((m) => norm(m.email) && norm(m.email) === norm(it.assignee?.email));
        const givenBy = it.managerName && it.managerName !== 'Admin' ? it.managerName : it.givenBy;
        const status = it.status || 'todo';
        const dueKey = dayKey(it.dueDate);
        const doneKey = status === 'done' ? dayKey(it.completedAt) : null;

        rows.push([
          project.name,
          !givenBy || givenBy === 'Admin' ? defaultManager : givenBy,
          retro?.title || it.sourceRetroTitle || '',
          fmtDay(dayKey(retro?.startDate)),
          fmtDay(dayKey(retro?.endDate)),
          it.title,
          it.assignee?.name || '',
          member ? await roleLabel(member.role) : '',
          it.priority ? it.priority.charAt(0).toUpperCase() + it.priority.slice(1) : '',
          STATUS_LABELS[status] || status,
          fmtDay(dueKey),
          fmtDay(dayKey(it.inProgressAt)),
          fmtDay(dayKey(it.inReviewAt)),
          fmtDay(doneKey),
          overdue(dueKey, doneKey, status, todayKey),
        ]);
      }
    }
    return rows;
  }

  toCsv(rows) {
    const lines = [HEADERS, ...rows].map((r) => r.map(cell).join(','));
    return `﻿${lines.join('\r\n')}\r\n`;
  }

  async findProject(idOrKey) {
    if (!idOrKey) return null;
    if (mongoose.Types.ObjectId.isValid(idOrKey) && /^[0-9a-fA-F]{24}$/.test(idOrKey)) {
      const byId = await Project.findById(idOrKey).lean();
      if (byId) return byId;
    }
    return Project.findOne({ key: String(idOrKey).toUpperCase() }).lean();
  }

  /** One project's action items. Needs "action_items.export_csv" in that project. */
  async exportProject(idOrKey, user) {
    const project = await this.findProject(idOrKey);
    if (!project) {
      const err = new Error('Project not found');
      err.statusCode = 404;
      throw err;
    }
    await permissionService.assertProjectPermission(
      project,
      user,
      EXPORT_KEY,
      'Access Denied: Your role cannot download action items as CSV in this project.'
    );
    const rows = await this.rowsForProject(project, await this.roleLabeller(), dayKey(new Date()));
    return { filename: `${project.key || 'project'}-action-items.csv`, csv: this.toCsv(rows) };
  }

  /** Every project's action items in one file. Admin only. */
  async exportAll(user) {
    if (!permissionService.isAdmin(user)) {
      const err = new Error('Access Denied: Only an Admin can download action items for all projects.');
      err.statusCode = 403;
      throw err;
    }
    const projects = await Project.find({}).sort({ name: 1 }).lean();
    const roleLabel = await this.roleLabeller();
    const todayKey = dayKey(new Date());
    const rows = [];
    for (const p of projects) rows.push(...(await this.rowsForProject(p, roleLabel, todayKey)));
    return { filename: 'all-projects-action-items.csv', csv: this.toCsv(rows) };
  }
}

export const actionItemExportService = new ActionItemExportService();
export default actionItemExportService;
