export type Role = 'Owner' | 'Admin' | 'Viewer';

export const ROLES: readonly Role[] = ['Owner', 'Admin', 'Viewer'] as const;

export function isRole(value: unknown): value is Role {
  return (
    typeof value === 'string' && (ROLES as readonly string[]).includes(value)
  );
}
