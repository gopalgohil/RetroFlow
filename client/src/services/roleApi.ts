import { api, ENDPOINTS } from '@/lib/api';
import { Role, PermissionCatalog, RolePayload, AssignableRole } from '@/types/role';

interface Wrapped<T> {
  data: T;
  message?: string;
}

export interface AuditLogEntry {
  _id: string;
  action: string;
  actorEmail: string;
  actorName?: string;
  summary: string;
  projectName?: string;
  createdAt: string;
}

export class RoleApiService {
  static async getAuditLog(page = 1): Promise<{ items: AuditLogEntry[]; total: number; pageSize: number }> {
    const res = await api.get<Wrapped<{ items: AuditLogEntry[]; total: number; pageSize: number }>>(
      `${ENDPOINTS.ROLES}/audit-log?page=${page}&limit=20`
    );
    return res.data;
  }

  static async getCatalog(): Promise<PermissionCatalog> {
    const res = await api.get<Wrapped<PermissionCatalog>>(`${ENDPOINTS.ROLES}/catalog`);
    return res.data;
  }

  /** Roles any signed-in user can pick in a role dropdown. */
  static async listAssignable(): Promise<AssignableRole[]> {
    const res = await api.get<Wrapped<AssignableRole[]>>(`${ENDPOINTS.ROLES}/assignable`);
    return Array.isArray(res.data) ? res.data : [];
  }

  static async listRoles(): Promise<Role[]> {
    const res = await api.get<Wrapped<Role[]>>(ENDPOINTS.ROLES);
    return Array.isArray(res.data) ? res.data : [];
  }

  static async createRole(payload: RolePayload): Promise<Role> {
    const res = await api.post<Wrapped<Role>>(ENDPOINTS.ROLES, payload);
    return res.data;
  }

  static async updateRole(id: string, payload: RolePayload): Promise<Role> {
    const res = await api.put<Wrapped<Role>>(`${ENDPOINTS.ROLES}/${id}`, payload);
    return res.data;
  }

  static async deleteRole(id: string): Promise<void> {
    await api.delete(`${ENDPOINTS.ROLES}/${id}`);
  }
}

export default RoleApiService;
