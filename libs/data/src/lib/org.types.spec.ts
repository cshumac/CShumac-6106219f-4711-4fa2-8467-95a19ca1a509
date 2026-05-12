import {
  isPermission,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type Organization,
  type Permission,
} from './org.types';
import { ROLES } from './role.types';

describe('org.types', () => {
  describe('Organization shape', () => {
    it('supports a parent org with parentOrgId === null', () => {
      const parent: Organization = {
        id: 'org-a',
        name: 'OrgA',
        parentOrgId: null,
      };
      expect(parent.parentOrgId).toBeNull();
    });

    it('supports a child org pointing at its parent via parentOrgId', () => {
      const child: Organization = {
        id: 'org-a-child',
        name: 'OrgA-child',
        parentOrgId: 'org-a',
      };
      expect(child.parentOrgId).toBe('org-a');
    });
  });

  describe('PERMISSIONS', () => {
    it('declares the canonical permissions in stable order', () => {
      expect([...PERMISSIONS]).toEqual([
        'task:create',
        'task:read',
        'task:update',
        'task:delete',
        'audit:read',
      ]);
    });
  });

  describe('isPermission', () => {
    it.each(PERMISSIONS as readonly string[])('accepts canonical %p', (p) => {
      expect(isPermission(p)).toBe(true);
    });

    it.each([
      ['unknown action', 'task:execute'],
      ['admin wildcard', 'admin:everything'],
      ['empty string', ''],
      ['number', 42],
      ['null', null],
      ['undefined', undefined],
    ])('rejects %s (%p)', (_label, value) => {
      expect(isPermission(value)).toBe(false);
    });
  });

  describe('ROLE_PERMISSIONS', () => {
    it('has an entry for every Role declared in role.types', () => {
      for (const role of ROLES) {
        expect(ROLE_PERMISSIONS[role]).toBeDefined();
      }
    });

    it('grants Owner every permission (all CRUD + audit:read)', () => {
      expect([...ROLE_PERMISSIONS.Owner].sort()).toEqual(
        [...PERMISSIONS].sort(),
      );
    });

    it('grants Admin task:create/read/update + audit:read but NOT task:delete', () => {
      const admin = ROLE_PERMISSIONS.Admin as readonly Permission[];
      expect(admin).toEqual(
        expect.arrayContaining([
          'task:create',
          'task:read',
          'task:update',
          'audit:read',
        ]),
      );
      expect(admin).not.toContain('task:delete');
    });

    it('grants Viewer only task:read (no audit, no mutation)', () => {
      expect([...ROLE_PERMISSIONS.Viewer]).toEqual(['task:read']);
    });
  });
});
