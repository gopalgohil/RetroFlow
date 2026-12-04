import mongoose from 'mongoose';
import Role from '../models/Role.js';
import { ApiError } from '../utils/ApiError.js';
import {
  PERMISSION_MODULES,
  ACTION_LABELS,
  SYSTEM_ROLES,
  isValidPermissionKey,
} from '../config/permissions.config.js';
import permissionService from './permission.service.js';

const ROLE_NAME_RX = /^[a-z][a-z0-9_]{1,39}$/;

const cleanPermissions = (permissions) =>
  Array.from(new Set((Array.isArray(permissions) ? permissions : []).filter(isValidPermissionKey)));

class RoleService {
  constructor() {
    this.seedPromise = null;
  }

  // Inserts any missing system roles. Never overwrites roles an Admin already edited.
  async ensureSystemRoles() {
    if (!this.seedPromise) {
      this.seedPromise = (async () => {
        for (const sys of SYSTEM_ROLES) {
          await Role.updateOne(
            { name: sys.name },
            { $setOnInsert: { ...sys, createdBy: 'system' } },
            { upsert: true }
          );
        }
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

  async createRole(payload, actorEmail) {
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
    return role.toObject();
  }

  async updateRole(id, payload, actorEmail) {
    const role = await Role.findById(mongoose.Types.ObjectId.isValid(id) ? id : null);
    if (!role) throw ApiError.notFound('Role not found');
    if (role.type === 'super_admin') {
      throw ApiError.forbidden('The Workspace Admin role is locked and cannot be edited.');
    }

    if (payload.label !== undefined) {
      const label = payload.label.toString().trim();
      if (label.length < 2 || label.length > 50) {
        throw ApiError.badRequest('Role label must be between 2 and 50 characters.');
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
    permissionService.invalidate();
    return role.toObject();
  }

  async deleteRole(id) {
    const role = await Role.findById(mongoose.Types.ObjectId.isValid(id) ? id : null);
    if (!role) throw ApiError.notFound('Role not found');
    if (role.type !== 'custom') {
      throw ApiError.forbidden('System roles cannot be deleted.');
    }
    await role.deleteOne();
    permissionService.invalidate();
    return { id, name: role.name };
  }
}

export const roleService = new RoleService();
export default roleService;
