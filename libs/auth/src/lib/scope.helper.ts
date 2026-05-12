import type { Role } from '@turbo-vets-init/data';

export interface OrgLookup {
  /** Return all orgIds whose `parentOrgId` equals the given parent. */
  findChildOrgIds(parentOrgId: string): Promise<string[]>;
}

export interface ScopedUser {
  orgId: string;
  role: Role;
}

/**
 * The set of orgIds the user is allowed to act within.
 * Owner of a parent org inherits its children; Admin/Viewer are scoped to their own org only.
 * 2-level hierarchy is hard-coded by design (PLAN.md §AI scope locked, issue 02).
 */
export async function getEffectiveOrgIds(
  user: ScopedUser,
  orgs: OrgLookup,
): Promise<string[]> {
  if (user.role !== 'Owner') return [user.orgId];
  const children = await orgs.findChildOrgIds(user.orgId);
  const all = [user.orgId, ...children];
  return Array.from(new Set(all));
}
