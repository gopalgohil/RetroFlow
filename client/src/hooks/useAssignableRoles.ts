import { useEffect, useState } from 'react';
import RoleApiService from '@/services/roleApi';
import type { AssignableRole } from '@/types/role';

// Built-in roles, used until the server answers (or if it can't be reached).
const FALLBACK_ROLES: AssignableRole[] = [
  { name: 'manager', label: 'Project Manager', type: 'system', value: 'Manager' },
  { name: 'project_lead', label: 'Project Lead', type: 'system', value: 'Project Lead' },
  { name: 'developer', label: 'Developer', type: 'system', value: 'Developer' },
  { name: 'qa_engineer', label: 'QA Engineer', type: 'system', value: 'QA' },
  { name: 'devops', label: 'DevOps Engineer', type: 'system', value: 'DevOps' },
];

// Only Workspace Admins may give these roles.
const LEAD_ROLE_NAMES = new Set(['manager', 'project_lead']);

let cached: AssignableRole[] | null = null;
let inflight: Promise<AssignableRole[]> | null = null;

function fetchRoles(): Promise<AssignableRole[]> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = RoleApiService.listAssignable()
      .then((roles) => {
        cached = roles.length ? roles : FALLBACK_ROLES;
        return cached;
      })
      .catch(() => FALLBACK_ROLES)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Forget the cached list, e.g. after an Admin creates, renames or deletes a role. */
export function invalidateAssignableRoles() {
  cached = null;
}

export const isLeadRoleValue = (value: string) =>
  value === 'Manager' || value === 'Project Lead';

/**
 * Roles for a role dropdown. Member roles come first (Developer, QA, DevOps, then custom roles),
 * followed by Manager and Project Lead, which are only included for Workspace Admins.
 */
export function useAssignableRoles(isAdmin: boolean) {
  const [roles, setRoles] = useState<AssignableRole[]>(cached || FALLBACK_ROLES);

  useEffect(() => {
    let alive = true;
    fetchRoles().then((r) => {
      if (alive) setRoles(r);
    });
    return () => {
      alive = false;
    };
  }, []);

  const memberRoles = roles.filter((r) => !LEAD_ROLE_NAMES.has(r.name));
  const leadRoles = roles.filter((r) => LEAD_ROLE_NAMES.has(r.name));

  return {
    /** Every role this user may hand out. */
    options: isAdmin ? [...memberRoles, ...leadRoles] : memberRoles,
    memberRoles,
    leadRoles,
  };
}
