import * as barrel from './index';

describe('libs/auth barrel', () => {
  it('re-exports Issue 01 surfaces (password, JWT, audit)', () => {
    expect(barrel).toHaveProperty('hashPassword');
    expect(barrel).toHaveProperty('verifyPassword');
    expect(barrel).toHaveProperty('JwtAuthGuard');
    expect(barrel).toHaveProperty('JwtStrategy');
    expect(barrel).toHaveProperty('Public');
    expect(barrel).toHaveProperty('AUDIT_LOGGER');
    expect(barrel).toHaveProperty('NoopAuditLogger');
  });

  it('re-exports Issue 02 surfaces (Roles decorator, RolesGuard, scope helper)', () => {
    expect(barrel).toHaveProperty('Roles');
    expect(barrel).toHaveProperty('ROLES_KEY');
    expect(barrel).toHaveProperty('RolesGuard');
    expect(barrel).toHaveProperty('getEffectiveOrgIds');
  });
});
