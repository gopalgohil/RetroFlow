import { asyncHandler } from '../middlewares/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import roleService from '../services/role.service.js';
import auditService from '../services/audit.service.js';
import permissionService from '../services/permission.service.js';

class RoleController {
  getCatalog = asyncHandler(async (req, res) => {
    return ApiResponse.ok(res, roleService.getCatalog(), 'Permission catalog fetched');
  });

  listRoles = asyncHandler(async (req, res) => {
    const roles = await roleService.listRoles();
    return ApiResponse.ok(res, roles, 'Roles fetched');
  });

  listAssignable = asyncHandler(async (req, res) => {
    const roles = await permissionService.assignableRoles();
    return ApiResponse.ok(res, roles, 'Assignable roles fetched');
  });

  listAuditLog = asyncHandler(async (req, res) => {
    const data = await auditService.list({ limit: req.query.limit, page: req.query.page, action: req.query.action });
    return ApiResponse.ok(res, data, 'Audit log fetched');
  });

  getRole = asyncHandler(async (req, res) => {
    const role = await roleService.getRole(req.params.id);
    return ApiResponse.ok(res, role, 'Role fetched');
  });

  createRole = asyncHandler(async (req, res) => {
    const role = await roleService.createRole(req.body || {}, req.user?.email, req.user);
    return ApiResponse.created(res, role, `Role "${role.label}" created`);
  });

  updateRole = asyncHandler(async (req, res) => {
    const role = await roleService.updateRole(req.params.id, req.body || {}, req.user?.email, req.user);
    return ApiResponse.ok(res, role, `Role "${role.label}" updated`);
  });

  deleteRole = asyncHandler(async (req, res) => {
    const result = await roleService.deleteRole(req.params.id, req.user);
    return ApiResponse.ok(res, result, 'Role deleted');
  });
}

export const roleController = new RoleController();
export default roleController;
