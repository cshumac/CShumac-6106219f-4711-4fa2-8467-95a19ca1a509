import type { Role } from './role.types';

export interface Organization {
  id: string;
  name: string;
  parentOrgId: string | null;
}

export type Permission =
  | 'task:create'
  | 'task:read'
  | 'task:update'
  | 'task:delete'
  | 'audit:read';

export const PERMISSIONS: readonly Permission[] = [
  'task:create',
  'task:read',
  'task:update',
  'task:delete',
  'audit:read',
] as const;

export function isPermission(value: unknown): value is Permission {
  return (
    typeof value === 'string' &&
    (PERMISSIONS as readonly string[]).includes(value)
  );
}

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  Owner: ['task:create', 'task:read', 'task:update', 'task:delete', 'audit:read'],
  Admin: ['task:create', 'task:read', 'task:update', 'audit:read'],
  Viewer: ['task:read'],
};
