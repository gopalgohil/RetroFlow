export type RoleType = 'super_admin' | 'system' | 'custom';

export interface Role {
  _id: string;
  name: string;
  label: string;
  description?: string;
  type: RoleType;
  permissions: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PermissionModule {
  key: string;
  label: string;
  icon: string;
  actions: string[];
  extras: string[];
}

export interface PermissionCatalog {
  modules: PermissionModule[];
  actionLabels: Record<string, string>;
}

export interface RolePayload {
  name?: string;
  label?: string;
  description?: string;
  permissions?: string[];
}
