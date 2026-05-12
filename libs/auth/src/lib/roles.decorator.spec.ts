import { Reflector } from '@nestjs/core';
import { ROLES_KEY, Roles } from './roles.decorator';

describe('@Roles() decorator', () => {
  it('attaches the roles array under ROLES_KEY metadata on the decorated handler', () => {
    class C {
      @Roles('Owner', 'Admin')
      handler() {
        return 1;
      }
    }
    const reflector = new Reflector();
    const meta = reflector.get(ROLES_KEY, C.prototype.handler);
    expect(meta).toEqual(['Owner', 'Admin']);
  });

  it('attaches a single-role array when called with one role', () => {
    class C {
      @Roles('Viewer')
      handler() {
        return 1;
      }
    }
    const reflector = new Reflector();
    const meta = reflector.get(ROLES_KEY, C.prototype.handler);
    expect(meta).toEqual(['Viewer']);
  });

  it('attaches an empty array when called with no args (sentinel for "any authed user")', () => {
    class C {
      @Roles()
      handler() {
        return 1;
      }
    }
    const reflector = new Reflector();
    const meta = reflector.get(ROLES_KEY, C.prototype.handler);
    expect(meta).toEqual([]);
  });

  it('also attaches metadata at the class level when used as a class decorator', () => {
    @Roles('Owner')
    class C {
      handler() {
        return 1;
      }
    }
    const reflector = new Reflector();
    const meta = reflector.get(ROLES_KEY, C);
    expect(meta).toEqual(['Owner']);
  });
});
