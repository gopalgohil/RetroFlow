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

// Role strings stored on members that don't match a role's value/label/name directly.
const ROLE_ALIASES: Record<string, string> = {
  'project manager': 'manager',
  'team lead': 'project_lead',
  'tech lead': 'project_lead',
  lead: 'project_lead',
  'qa engineer': 'qa_engineer',
  'qa / tester': 'qa_engineer',
  tester: 'qa_engineer',
  'devops engineer': 'devops',
};

const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Finds the role a stored role string ("QA", "Manager", "Scrum Master") refers to. */
export function findRole(roles: AssignableRole[], roleString?: string | null): AssignableRole | undefined {
  const r = (roleString || '').toLowerCase().trim();
  if (!r) return undefined;
  const byAlias = ROLE_ALIASES[r];
  return (
    roles.find((x) => x.value.toLowerCase() === r) ||
    roles.find((x) => x.label.toLowerCase() === r) ||
    roles.find((x) => x.name === slug(r)) ||
    (byAlias ? roles.find((x) => x.name === byAlias) : undefined)
  );
}

/**
 * Returns a function that turns a stored role string into the label set on the Roles & Permissions
 * page, so renaming a role there shows up everywhere. Unknown strings are returned unchanged.
 */
export function useRoleLabel() {
  const { options } = useAssignableRoles(true);
  return (roleString?: string | null) => findRole(options, roleString)?.label || roleString || '';
}
