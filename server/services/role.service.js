import mongoose from 'mongoose';
import Role from '../models/Role.js';
import Project from '../models/Project.js';
import User from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import {
  PERMISSION_MODULES,
  ACTION_LABELS,
  SYSTEM_ROLES,
  isValidPermissionKey,
} from '../config/permissions.config.js';
import permissionService from './permission.service.js';
import auditService from './audit.service.js';

const ROLE_NAME_RX = /^[a-z][a-z0-9_]{1,39}$/;

const escapeRx = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exactRx = (v) => new RegExp(`^${escapeRx(v.trim())}$`, 'i');

const cleanPermissions = (permissions) =>
  Array.from(new Set((Array.isArray(permissions) ? permissions : []).filter(isValidPermissionKey)));

// New permissions that existing built-in roles should receive once.
const PERMISSION_GRANTS = [{ key: 'action_items.export_csv', roles: ['manager'] }];

// Permissions taken away from built-in roles once. An Admin can grant them back afterwards
// because the marker in migratedKeys stops this from running again.
const PERMISSION_REVOKES = [{ key: 'projects.update', roles: ['project_lead'] }];

class RoleService {
  constructor() {
    this.seedPromise = null;
  }

  // Inserts any missing system roles. Never overwrites roles an Admin already edited.
  async ensureSystemRoles() {
    if (!this.seedPromise) {
      this.seedPromise = (async () => {
        for (const sys of SYSTEM_ROLES) {
          if (sys.type === 'super_admin') {
            // The Super Admin role is locked in the UI, so it always follows the config
            // (label, description and the full permission list).
            const { name, ...fields } = sys;
            await Role.updateOne(
              { name },
              { $set: fields, $setOnInsert: { name, createdBy: 'system' } },
              { upsert: true }
            );
            continue;
          }
          await Role.updateOne(
            { name: sys.name },
            { $setOnInsert: { ...sys, createdBy: 'system' } },
            { upsert: true }
          );
        }
        for (const { key, roles } of PERMISSION_GRANTS) {
          await Role.updateMany(
            { name: { $in: roles }, migratedKeys: { $ne: key } },
            { $addToSet: { permissions: key, migratedKeys: key } }
          );
        }
        for (const { key, roles } of PERMISSION_REVOKES) {
          const marker = `revoke:${key}`;
          await Role.updateMany(
            { name: { $in: roles }, migratedKeys: { $ne: marker } },
            { $pull: { permissions: key }, $addToSet: { migratedKeys: marker } }
          );
        }
        // The old default labels were shortened; rename only if an Admin hasn't changed them.
        await Role.updateOne({ name: 'qa_engineer', label: 'QA Engineer' }, { $set: { label: 'QA' } });
        await Role.updateOne({ name: 'devops', label: 'DevOps Engineer' }, { $set: { label: 'DevOps' } });
      })().catch((err) => {
        this.seedPromise = null;
        throw err;
      });
    }
    return this.seedPromise;
  }

  getCatalog() {
    return { modules: PERMISSION_MODULES, actionLabels: ACTION_LABELS };
  }

  async listRoles() {
    await this.ensureSystemRoles();
    const order = { super_admin: 0, system: 1, custom: 2 };
    const systemOrder = SYSTEM_ROLES.map((r) => r.name);
    const roles = await Role.find({}).lean();
    return roles.sort((a, b) => {
      if (order[a.type] !== order[b.type]) return order[a.type] - order[b.type];
      if (a.type === 'system') return systemOrder.indexOf(a.name) - systemOrder.indexOf(b.name);
      return new Date(a.createdAt) - new Date(b.createdAt);
    });
  }

  async getRole(id) {
    await this.ensureSystemRoles();
    if (!mongoose.Types.ObjectId.isValid(id)) throw ApiError.notFound('Role not found');
    const role = await Role.findById(id).lean();
    if (!role) throw ApiError.notFound('Role not found');
    return role;
  }

  async createRole(payload, actorEmail, actor = null) {
    await this.ensureSystemRoles();
    const name = (payload.name || '').toString().toLowerCase().trim();
    const label = (payload.label || '').toString().trim();

    if (!ROLE_NAME_RX.test(name)) {
      throw ApiError.badRequest('Role name must be 2-40 lowercase letters, numbers or underscores (e.g. qa_engineer).');
    }
    if (label.length < 2 || label.length > 50) {
      throw ApiError.badRequest('Role label must be between 2 and 50 characters.');
    }
    if (await Role.exists({ name })) {
      throw ApiError.conflict(`A role named "${name}" already exists.`);
    }

    const role = await Role.create({
      name,
      label,
      description: (payload.description || '').toString().trim().slice(0, 200),
      type: 'custom',
      permissions: cleanPermissions(payload.permissions),
      createdBy: actorEmail,
      updatedBy: actorEmail,
    });
    permissionService.invalidate();
    await auditService.record({
      action: 'role.create', actor: actor, targetType: 'role', targetLabel: role.label,
      summary: `Created role "${role.label}" with ${role.permissions.length} permission(s)`,
      changes: { permissions: role.permissions },
    });
    return role.toObject();
  }

  async updateRole(id, payload, actorEmail, actor = null) {
    const role = await Role.findById(mongoose.Types.ObjectId.isValid(id) ? id : null);
    if (!role) throw ApiError.notFound('Role not found');
    if (role.type === 'super_admin') {
      throw ApiError.forbidden('The Super Admin role is locked and cannot be edited.');
    }

    let renamedFrom = null;
    const before = { label: role.label, description: role.description, permissions: [...(role.permissions || [])] };
    if (payload.label !== undefined) {
      const label = payload.label.toString().trim();
      if (label.length < 2 || label.length > 50) {
        throw ApiError.badRequest('Role label must be between 2 and 50 characters.');
      }
      if (label.toLowerCase() !== role.label.toLowerCase()) {
        const clash = await Role.findOne({ _id: { $ne: role._id }, label: exactRx(label) }).lean();
        if (clash) throw ApiError.conflict(`Another role is already labelled "${label}".`);
        renamedFrom = role.label;
      }
      role.label = label;
    }
    if (payload.description !== undefined) {
      role.description = payload.description.toString().trim().slice(0, 200);
    }
    if (payload.permissions !== undefined) {
      role.permissions = cleanPermissions(payload.permissions);
    }
    // Role "name" is the stable identifier and cannot be renamed.
    role.updatedBy = actorEmail;
    await role.save();

    // Custom roles are stored on members by label, so carry a label change over to them.
    // (Built-in roles are stored as "Manager", "QA"... and resolve by name, so they need nothing.)
    if (renamedFrom && role.type === 'custom') {
      const rx = exactRx(renamedFrom);
      await Promise.all([
        Project.updateMany(
          { 'members.role': rx },
          { $set: { 'members.$[m].role': role.label } },
          { arrayFilters: [{ 'm.role': rx }] }
        ),
        User.updateMany({ projectRole: rx }, { $set: { projectRole: role.label } }),
      ]);
    }
    permissionService.invalidate();

    const added = role.permissions.filter((k) => !before.permissions.includes(k));
    const removed = before.permissions.filter((k) => !role.permissions.includes(k));
    const labelChanged = before.label !== role.label;
    if (added.length || removed.length || labelChanged || before.description !== role.description) {
      const parts = [];
      if (labelChanged) parts.push(`renamed "${before.label}" to "${role.label}"`);
      if (added.length) parts.push(`granted ${added.length}`);
      if (removed.length) parts.push(`revoked ${removed.length}`);
      await auditService.record({
        action: 'role.update', actor: actor || actorEmail, targetType: 'role', targetLabel: role.label,
        summary: `Role "${role.label}": ${parts.join(', ') || 'description changed'}`,
        changes: { added, removed, label: labelChanged ? { from: before.label, to: role.label } : undefined },
      });
    }
    return role.toObject();
  }

  async deleteRole(id, actor = null) {
    const role = await Role.findById(mongoose.Types.ObjectId.isValid(id) ? id : null);
    if (!role) throw ApiError.notFound('Role not found');
    if (role.type !== 'custom') {
      throw ApiError.forbidden('System roles cannot be deleted.');
    }
    // Members holding a deleted role would silently fall back to Developer, so refuse instead.
    const matchers = [exactRx(role.label), exactRx(role.name)];
    const [projectsUsing, usersUsing] = await Promise.all([
      Project.countDocuments({ 'members.role': { $in: matchers } }),
      User.countDocuments({ projectRole: { $in: matchers } }),
    ]);
    if (projectsUsing || usersUsing) {
      const parts = [];
      if (usersUsing) parts.push(`${usersUsing} member${usersUsing === 1 ? '' : 's'} (workspace role)`);
      if (projectsUsing) parts.push(`${projectsUsing} project${projectsUsing === 1 ? '' : 's'}`);
      throw ApiError.conflict(
        `"${role.label}" is still assigned in ${parts.join(' and ')}. Give those members another role first.`
      );
    }
    await role.deleteOne();
    permissionService.invalidate();
    await auditService.record({
      action: 'role.delete', actor, targetType: 'role', targetLabel: role.label,
      summary: `Deleted role "${role.label}"`, changes: { permissions: role.permissions },
    });
    return { id, name: role.name };
  }
}

export const roleService = new RoleService();
export default roleService;
