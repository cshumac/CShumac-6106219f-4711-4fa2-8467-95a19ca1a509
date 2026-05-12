import { isRole, ROLES } from './role.types';

describe('role.types', () => {
  it('declares Owner, Admin, Viewer in canonical order', () => {
    expect([...ROLES]).toEqual(['Owner', 'Admin', 'Viewer']);
  });

  describe('isRole', () => {
    it.each(['Owner', 'Admin', 'Viewer'])(
      'accepts the canonical role %p',
      (role) => {
        expect(isRole(role)).toBe(true);
      },
    );

    it.each([
      ['lowercased role', 'owner'],
      ['mistyped role', 'Hacker'],
      ['number', 42],
      ['null', null],
      ['undefined', undefined],
    ])('rejects %s (%p)', (_label, value) => {
      expect(isRole(value)).toBe(false);
    });
  });
});
